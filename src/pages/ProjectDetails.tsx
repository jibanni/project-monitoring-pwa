import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useParams, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { refreshSharedProjects } from '../lib/projectDataCache'
import { useAuth } from '../context/AuthContext'
import { useDesktopViewport } from '../hooks/useDesktopViewport'
import { AIDE_MEMOIRE_FILE_LIMIT, aideMemoireDocumentToBlob, getRecentLocalAideMemoireDocuments, getWorkingProjectUpdateDraftId, offlineDb, pruneSyncedAideMemoireCache, saveAideMemoireDocument, type OfflineAideMemoire, type OfflineAideMemoireDocument } from '../lib/offlineDb'
import { createFormDraftKey, loadFormDraftEntry } from '../lib/formDraftStorage'
import { getOfficialProjectCost, getProjectDisplayStatus, getTargetPhysicalInfo } from '../utils/projectVariance'
import { getPmsRiskLevel } from '../utils/projectStatus'
import { canEditProjectRecord, canUpdateProject, canViewProject } from '../utils/aorAccess'
import { getProjectPhotoStoragePaths, removeDeletedProjectPhotoFiles, getProjectPhotoPage } from '../services/photoService'
import { getProjectFundingProgram } from '../utils/program'
import {
  generateProjectBrieferPdf,
  type ProjectBrieferUpdate,
} from '../utils/reportExport'
import {
  canonicalizeRegion10Lgu,
  canonicalizeRegion10ProvinceOrHuc,
  getCanonicalProjectLgu,
  getCanonicalProjectProvinceOrHuc,
} from '../data/region10Directory'
import { readPageView, writePageView } from '../lib/pageViewMemory'
import '../styles/projectDetails.css'
import '../styles/projectDetailsUnifiedHero.css'
import '../styles/pageHero.css'
import '../styles/projectDetailsDesktopPolish.css'
import { getDriveImageOpenUrl, getDriveImagePreviewUrl } from '../utils/driveImageUrl'
import ActionMenu from '../components/ActionMenu'
import AideMemoireGenerationDialog from '../components/AideMemoireGenerationDialog'
import DesktopProjectDetails from '../components/DesktopProjectDetails'
import { forgetRemovedDocument, removeProjectItem, type RemovableProjectItem } from '../services/adminProjectItemService'
import {
  getProjectAideMemoireDocuments,
  type CloudAideMemoireDocument,
} from '../services/projectDocumentService'

const PROJECT_UPDATE_HISTORY_LIMIT = 5
const PROJECT_PHOTO_PAGE_SIZE = 5

function toNumber(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0

  const numericValue =
    typeof value === 'number'
      ? value
      : Number(String(value).replace(/,/g, '').trim())

  return Number.isFinite(numericValue) ? numericValue : 0
}

function formatCurrency(value: unknown) {
  return (
    'Php ' +
    toNumber(value).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  )
}

function formatPercent(value: unknown) {
  return (
    toNumber(value).toLocaleString('en-US', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }) + '%'
  )
}

function clampPercent(value: unknown) {
  const numberValue = toNumber(value)

  if (numberValue < 0) return 0
  if (numberValue > 100) return 100

  return numberValue
}

function formatDate(value: unknown) {
  const rawValue = String(value ?? '').trim()

  if (!rawValue) return '-'

  const date = new Date(rawValue)

  if (Number.isNaN(date.getTime())) return rawValue

  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  })
}


function getDisplayValue(value: unknown, fallback = '-') {
  const displayValue = String(value ?? '').trim()
  return displayValue || fallback
}

function formatAideSavedTime(value: string) {
  const normalized = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(value)
    ? `${value.replace(' ', 'T')}Z`
    : value
  const time = new Date(normalized)
  if (!Number.isFinite(time.getTime())) return formatDate(value)
  return time.toLocaleString('en-US', {
    timeZone: 'Asia/Manila',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function formatFundingYear(value: unknown) {
  const rawValue = getDisplayValue(value, '')

  if (!rawValue) return '-'

  const cleaned = rawValue.replace(/^FY\s*/i, '').trim()

  return cleaned ? `FY ${cleaned}` : '-'
}

function formatFundingDisplay(project: any) {
  const source = project ? getProjectFundingProgram(project) : ''

  return source || '-'
}

function normalizeClassName(value: unknown) {
  const normalized = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')

  return normalized || 'unknown'
}


function toLocationTitleCase(value?: string | null) {
  const normalized = String(value ?? '').trim().replace(/\s+/g, ' ')

  if (!normalized) return ''

  return normalized
    .toLocaleLowerCase('en-PH')
    .replace(/(^|[\s,./()\-–—])([a-z])/g, (_match, separator: string, letter: string) => {
      return `${separator}${letter.toLocaleUpperCase('en-PH')}`
    })
    .replace(/\bLgu\b/g, 'LGU')
    .replace(/\bHuc\b/g, 'HUC')
    .replace(/\bCdo\b/g, 'CDO')
}

function getDetailsHeroTitleSizeClass(value?: string | null) {
  const length = String(value ?? '').trim().length

  if (length <= 24) return 'pd-unified-title-short'
  if (length <= 42) return 'pd-unified-title-medium'
  if (length <= 68) return 'pd-unified-title-long'
  return 'pd-unified-title-extra-long'
}


function normalizeComparisonText(value: unknown) {
  return String(value ?? '')
    .trim()
    .toLocaleLowerCase('en-PH')
    .replace(/\s+/g, ' ')
}

function sameComparisonText(left: unknown, right: unknown) {
  const leftValue = normalizeComparisonText(left)
  const rightValue = normalizeComparisonText(right)
  return Boolean(leftValue && rightValue && leftValue === rightValue)
}

function getBrieferProfileName(profile: any, fallback?: string | null) {
  const fullName = String(profile?.full_name ?? '').trim()
  if (fullName) return fullName

  const email = String(profile?.email ?? '').trim()
  if (email) return email

  const fallbackValue = String(fallback ?? '').trim()
  return fallbackValue ? `User ${fallbackValue.slice(0, 8)}` : ''
}

function formatBrieferEngineerName(value: unknown) {
  const name = String(value ?? '').trim()
  if (!name) return ''

  if (/^(engr\.?|engineer)\s/i.test(name)) return name
  return `Engineer ${name}`
}

function IconBack() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M15 18 9 12l6-6" />
      <path d="M9 12h10" />
    </svg>
  )
}

function IconPdf() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 2.75h8.1L19 7.65V21.25H6V2.75Z" />
      <path d="M14 2.75V8h5" />
      <path d="M8.8 15.8h6.4" />
      <path d="M8.8 18.15h4.6" />
      <path d="M8.8 11.4h6.4" />
    </svg>
  )
}

function IconUpdate() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </svg>
  )
}

function IconContinue() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4.5 8.25V4.5h3.75" />
      <path d="M5.1 6.15A8.25 8.25 0 1 1 4 13" />
      <path d="M12 8v4.5l3 1.75" />
    </svg>
  )
}


function IconMap() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M9 18.5 4.75 20V6L9 4.5l6 2 4.25-1.5v14L15 20.5l-6-2Z" />
      <path d="M9 4.5v14" />
      <path d="M15 6.5v14" />
    </svg>
  )
}

function IconEdit() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4.75 19.25 6 14.5 16.7 3.8a2.12 2.12 0 0 1 3 3L9 17.5l-4.25 1.75Z" />
      <path d="m14.9 5.6 3.5 3.5" />
    </svg>
  )
}

function IconDelete() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5.5 7.25h13" />
      <path d="M9.5 7.25V5.1h5v2.15" />
      <path d="M7.25 7.25 8 20h8l.75-12.75" />
      <path d="M10.25 10.75v5.75" />
      <path d="M13.75 10.75v5.75" />
    </svg>
  )
}

function IconCopy() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 8.25A2.25 2.25 0 0 1 10.25 6h6.5A2.25 2.25 0 0 1 19 8.25v8.5A2.25 2.25 0 0 1 16.75 19h-6.5A2.25 2.25 0 0 1 8 16.75v-8.5Z" />
      <path d="M5 13.75V5.25A2.25 2.25 0 0 1 7.25 3h6.5" />
    </svg>
  )
}


function pms10FinancialNumber(value: unknown) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0
  }

  if (typeof value === 'string') {
    const cleaned = value.replace(/[^0-9.-]/g, '')
    const parsed = Number(cleaned)
    return Number.isFinite(parsed) ? parsed : 0
  }

  return 0
}

function resolveProjectFinancialAccomplishment(
  projectValue: unknown,
  _updateValues: unknown[],
) {
  // Display the imported official masterlist financial percentage.
  // On-site inspection disbursements and percentages are never substituted.
  const projectRecord =
    projectValue && typeof projectValue === 'object'
      ? (projectValue as Record<string, unknown>)
      : null
  const stored = projectRecord?.financial_accomplishment
  if (stored === null || stored === undefined || stored === '') return 0
  const parsed = pms10FinancialNumber(stored)
  return Math.max(0, Math.min(100, parsed))
}

export default function ProjectDetails() {
  const { id } = useParams()
  const navigate = useNavigate()
  const auth = useAuth() as any
  const isDesktopViewport = useDesktopViewport()
  const rememberedView = readPageView(`project-details:${id || 'unknown'}`, {
    photosExpanded: false,
    historyOpen: false,
  })
  const { isAdmin } = auth

  const [project, setProject] = useState<any>(null)
  const [updates, setUpdates] = useState<any[]>([])
  const [aideMemoireDrafts, setAideMemoireDrafts] = useState<OfflineAideMemoire[]>([])
  const [latestWorkingUpdateDraft, setLatestWorkingUpdateDraft] = useState<{
    projectId: string; ownerId: string; updatedAt: string; inspectionDate?: string
  } | null>(null)
  const [photos, setPhotos] = useState<Awaited<ReturnType<typeof getProjectPhotoPage>>['photos']>([])
  const [photoPage, setPhotoPage] = useState({ nextOffset: 0, hasMore: false })
  const [photosLoading, setPhotosLoading] = useState(false)
  const [photoPageError, setPhotoPageError] = useState('')
  const photoPageRequest = useRef<AbortController | null>(null)
  const adminRefreshRequest = useRef<AbortController | null>(null)
  const [loading, setLoading] = useState(true)
  const [dataSource, setDataSource] = useState('online')
  const [photosExpanded, setPhotosExpanded] = useState(Boolean(rememberedView.photosExpanded))
  const [historyOpen, setHistoryOpen] = useState(Boolean(rememberedView.historyOpen))
  const [portalReady, setPortalReady] = useState(false)
  const [isHeroCompact, setIsHeroCompact] = useState(false)
  const [accessDenied, setAccessDenied] = useState(false)
  const [copiedSubayCode, setCopiedSubayCode] = useState(false)
  const [localAideDocuments, setLocalAideDocuments] = useState<OfflineAideMemoireDocument[]>([])
  const [cloudAideDocuments, setCloudAideDocuments] = useState<CloudAideMemoireDocument[] | null>(null)
  const [aideGenerationRequest, setAideGenerationRequest] = useState<{ updateRef: string; source: 'online' | 'offline'; inspectionDate?: string } | null>(null)
  const [generatingProjectBriefer, setGeneratingProjectBriefer] = useState(false)
  const [deletingProject, setDeletingProject] = useState(false)

  useEffect(() => {
    setPortalReady(true)
  }, [])

  useEffect(() => {
    writePageView(`project-details:${id || 'unknown'}`, {
      photosExpanded,
      historyOpen,
    })
  }, [id, photosExpanded, historyOpen])

  useEffect(() => {
    if (!historyOpen || isDesktopViewport) return

    const previousOverflow = document.body.style.overflow

    document.body.style.overflow = 'hidden'

    function handleHistoryEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setHistoryOpen(false)
    }

    document.addEventListener('keydown', handleHistoryEscape)

    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', handleHistoryEscape)
    }
  }, [historyOpen, isDesktopViewport])


  useEffect(() => {
    let ticking = false

    function handleScroll() {
      if (ticking) return

      ticking = true

      window.requestAnimationFrame(() => {
        const nextCompact = window.scrollY > 48

        setIsHeroCompact((current) =>
          current === nextCompact ? current : nextCompact,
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

  useEffect(() => {
    setPhotosExpanded(false)
    setHistoryOpen(false)
    setPhotos([])
    setPhotoPage({ nextOffset: 0, hasMore: false })
    setPhotosLoading(false)
    setPhotoPageError('')
    const controller = new AbortController()
    void loadData(controller.signal)
    return () => {
      controller.abort()
      adminRefreshRequest.current?.abort()
      photoPageRequest.current?.abort()
      photoPageRequest.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    id,
    auth?.profile?.id,
    auth?.profile?.role,
    auth?.profile?.province,
    auth?.profile?.municipality,
    auth?.poEngineerLguAssignments?.length,
    auth?.roEngineerProvinceAssignments?.length,
  ])

  useEffect(() => {
    void loadAideMemoireDrafts()

    function refreshDrafts() {
      void loadAideMemoireDrafts()
      if (navigator.onLine) void loadCloudAideMemoireDocuments()
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') refreshDrafts()
    }

    function handleDraftSaved() {
      void loadAideMemoireDrafts()
    }

    window.addEventListener('focus', refreshDrafts)
    window.addEventListener('pms10:project-update-draft-saved', handleDraftSaved)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      window.removeEventListener('focus', refreshDrafts)
      window.removeEventListener('pms10:project-update-draft-saved', handleDraftSaved)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, auth?.user?.id, auth?.profile?.id])

  async function loadAideMemoireDrafts() {
    if (!id) {
      setAideMemoireDrafts([])
      setLatestWorkingUpdateDraft(null)
      setLocalAideDocuments([])
      return
    }

    try {
      const currentUserId = String(auth?.user?.id || auth?.profile?.id || '').trim()
      const workingId = currentUserId && getWorkingProjectUpdateDraftId(id, currentUserId)
      const shadow = workingId
        ? loadFormDraftEntry<{ inspectionDate?: string }>(createFormDraftKey('project-update', workingId, currentUserId))
        : null
      const drafts = await offlineDb.aide_memoires.where('project_id').equals(id).toArray()
      const draft = drafts.find((item) =>
        item.id === workingId && item.status === 'draft' && item.created_by === currentUserId,
      )
      const useShadow = shadow && (!draft || shadow.updatedAt >= draft.updated_at)
      setLatestWorkingUpdateDraft(shadow || draft ? {
        projectId: id,
        ownerId: currentUserId,
        updatedAt: useShadow ? shadow.updatedAt : draft?.updated_at || '',
        inspectionDate: useShadow ? shadow.data.inspectionDate : draft?.inspection_date,
      } : null)

      setAideMemoireDrafts(
        drafts
          .filter((draft) =>
            !draft.created_by || !currentUserId || draft.created_by === currentUserId,
          )
          .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || ''))),
      )

      await pruneSyncedAideMemoireCache(id).catch((error) => {
        console.warn('Unable to prune older local Aide Memoire files.', error)
      })
      let localDocs = await getRecentLocalAideMemoireDocuments(id)
      if (!localDocs.length) {
        const legacyRecord = drafts
          .filter((draft) => Boolean(draft.latest_pdf_blob))
          .sort((first, second) =>
            String(second.latest_pdf_generated_at || second.updated_at || '').localeCompare(
              String(first.latest_pdf_generated_at || first.updated_at || ''),
            ),
          )[0]

        if (legacyRecord?.latest_pdf_blob) {
          try {
            const migratedPdf = await saveAideMemoireDocument({
              aideMemoireId: legacyRecord.id,
              projectId: id,
              updateRef: legacyRecord.update_ref,
              format: 'pdf',
              fileName: legacyRecord.latest_pdf_file_name || 'Aide_Memoire.pdf',
              blob: legacyRecord.latest_pdf_blob,
              generatedAt: legacyRecord.latest_pdf_generated_at || legacyRecord.updated_at,
            })
            localDocs = [migratedPdf]
          } catch (migrationError) {
            console.warn('Unable to migrate the legacy Aide Memoire PDF.', migrationError)
          }
        }
      }
      setLocalAideDocuments(localDocs)
    } catch (error) {
      console.error('Unable to load Aide Memoire drafts for this project.', error)
      setAideMemoireDrafts([])
      setLatestWorkingUpdateDraft(null)
      setLocalAideDocuments([])
    }
  }

  async function loadCloudAideMemoireDocuments() {
    if (!id || !navigator.onLine) {
      setCloudAideDocuments(null)
      return
    }

    try {
      const documents = await getProjectAideMemoireDocuments(id)
      setCloudAideDocuments(documents)
    } catch (error) {
      console.error('Unable to load cloud Aide Memoire documents.', error)
      setCloudAideDocuments(null)
    }
  }

  function resumeLatestUpdateDraft() {
    if (!id || !resumableUpdateDraft) return
    navigate(`/projects/${id}/updates`)
  }

  async function loadOfflineData() {
    if (!id) return

    const cachedProject = await offlineDb.projects.get(id)
    const pendingUpdates = await offlineDb.project_updates
      .where('project_id')
      .equals(id)
      .toArray()

    if (cachedProject && !canViewProject(cachedProject, auth)) {
      setAccessDenied(true)
      setProject(null)
      setUpdates([])
      setPhotos([])
      setDataSource('offline')
      return
    }

    setAccessDenied(false)
    setProject(cachedProject || null)
    setUpdates(
      pendingUpdates
        .sort((a, b) =>
          String(b.inspection_date || b.created_at || '').localeCompare(
            String(a.inspection_date || a.created_at || ''),
          ),
        )
        .slice(0, PROJECT_UPDATE_HISTORY_LIMIT),
    )
    setPhotos([])
    setCloudAideDocuments(null)
    setDataSource('offline')
  }

  async function loadData(signal: AbortSignal, background = false) {
    if (!background) setLoading(true)

    if (!id) {
      setLoading(false)
      return
    }

    if (!navigator.onLine) {
      await loadOfflineData()
      if (!signal.aborted) setLoading(false)
      return
    }

    try {
      const projectResult = await supabase
        .from('projects')
        .select('*')
        .eq('id', id)
        .single()

      const updatesResult = await supabase
        .from('project_updates')
        .select('*')
        .eq('project_id', id)
        .order('inspection_date', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(PROJECT_UPDATE_HISTORY_LIMIT)

      if (signal.aborted) return

      if (projectResult.error) {
        throw projectResult.error
      }

      if (updatesResult.error) {
        throw updatesResult.error
      }

      const onlineProject = projectResult.data

      if (!canViewProject(onlineProject, auth)) {
        setAccessDenied(true)
        setProject(null)
        setUpdates([])
        setPhotos([])
        setDataSource('online')
        return
      }

      setAccessDenied(false)

      const firstPhotoPage = await getProjectPhotoPage(id, 0, PROJECT_PHOTO_PAGE_SIZE, signal)
      if (signal.aborted) return

      setProject(onlineProject)
      setUpdates(updatesResult.data || [])
      setPhotos(firstPhotoPage.photos)
      setPhotoPage({ nextOffset: firstPhotoPage.nextOffset, hasMore: firstPhotoPage.hasMore })
      setDataSource('online')
      await loadCloudAideMemoireDocuments()

      await offlineDb.projects.put({
        ...onlineProject,
        id: onlineProject.id,
        project_name: onlineProject.project_name || '',
        description: onlineProject.description || '',
        status: onlineProject.status || '',
        municipality: onlineProject.municipality || '',
        province: onlineProject.province || '',
        barangay: onlineProject.barangay || '',
        physical_accomplishment: onlineProject.physical_accomplishment ?? null,
        target_physical_accomplishment:
          onlineProject.target_physical_accomplishment ?? null,
        target_physical_as_of: onlineProject.target_physical_as_of || '',
        target_physical_source: onlineProject.target_physical_source || 'auto',
        financial_accomplishment: onlineProject.financial_accomplishment ?? null,
        risk_level: onlineProject.risk_level || '',
        project_type: onlineProject.project_type || '',
        funding_source: onlineProject.funding_source || '',
        funding_year: onlineProject.funding_year || '',
        implementing_office: onlineProject.implementing_office || '',
        contractor: onlineProject.contractor || '',
        budget: onlineProject.budget || 0,
        disbursement_amount: onlineProject.disbursement_amount ?? null,
        reverted_funds: onlineProject.reverted_funds ?? null,
        start_date: onlineProject.start_date || '',
        target_completion_date: onlineProject.target_completion_date || '',
        latitude: onlineProject.latitude || '',
        longitude: onlineProject.longitude || '',
        last_inspection_date: onlineProject.last_inspection_date || '',
        cached_at: new Date().toISOString(),
      } as any)
    } catch (error) {
      if (signal.aborted) return
      if (background) throw error
      console.error(error)
      await loadOfflineData()
    } finally {
      if (!signal.aborted) setLoading(false)
    }
  }

  async function handleRemoveProjectItem(item: RemovableProjectItem) {
    if (!id || !isAdmin || dataSource !== 'online' || !navigator.onLine) {
      throw new Error('Sign in as an admin and connect to the internet before removing project items.')
    }

    const controller = new AbortController()
    adminRefreshRequest.current?.abort()
    adminRefreshRequest.current = controller
    try {
      await removeProjectItem(id, item)
      if (controller.signal.aborted) return ''

      if (item.kind === 'update') {
        setUpdates((current) => current.filter((update) => String(update.id) !== item.id))
        try {
          await loadData(controller.signal, true)
        } catch (error) {
          console.error('The update was removed but project details could not be refreshed.', error)
          return 'Update removed. Reload this page to refresh project details.'
        }
      } else if (item.kind === 'photo') {
        photoPageRequest.current?.abort()
        photoPageRequest.current = null
        setPhotosLoading(false)
        setPhotos((current) => current.filter((photo) => String(photo.id) !== item.id))
        try {
          const firstPage = await getProjectPhotoPage(id, 0, PROJECT_PHOTO_PAGE_SIZE, controller.signal)
          if (controller.signal.aborted) return ''
          setPhotos(firstPage.photos)
          setPhotoPage({ nextOffset: firstPage.nextOffset, hasMore: firstPage.hasMore })
        } catch (error) {
          if (controller.signal.aborted) return ''
          console.error('The photo was removed but the gallery could not be refreshed.', error)
          setPhotoPage({ nextOffset: 0, hasMore: false })
          return 'Photo removed from PMS10. Reload this page to refresh the gallery.'
        }
      } else {
        setCloudAideDocuments((current) => current?.filter((document) => document.id !== item.id) ?? [])
        setLocalAideDocuments((current) => current.filter((document) => document.cloud_document_id !== item.id))
        try {
          await forgetRemovedDocument(id, item)
        } catch (error) {
          console.error('The document was removed but a local copy could not be cleared.', error)
          return 'Document removed from PMS10. A copy may still be saved on this device.'
        }
      }
      return ''
    } finally {
      if (adminRefreshRequest.current === controller) adminRefreshRequest.current = null
    }
  }

  async function loadMorePhotos() {
    if (!id || !photoPage.hasMore || photoPageRequest.current || adminRefreshRequest.current) return

    const controller = new AbortController()
    photoPageRequest.current = controller
    setPhotosLoading(true)
    setPhotoPageError('')

    try {
      const nextPage = await getProjectPhotoPage(id, photoPage.nextOffset, PROJECT_PHOTO_PAGE_SIZE, controller.signal)
      if (controller.signal.aborted) return

      setPhotos((current) => {
        const existingIds = new Set(current.map((photo) => photo.id))
        return [...current, ...nextPage.photos.filter((photo) => !existingIds.has(photo.id))]
      })
      setPhotoPage({ nextOffset: nextPage.nextOffset, hasMore: nextPage.hasMore })
    } catch (error) {
      if (controller.signal.aborted) return
      console.error('Unable to load more project photos.', error)
      setPhotoPageError('Could not load more photos. Please try again.')
    } finally {
      if (photoPageRequest.current === controller) {
        photoPageRequest.current = null
        setPhotosLoading(false)
      }
    }
  }

  const aideDraftByUpdate = useMemo(() => {
    const draftMap = new Map<string, OfflineAideMemoire>()

    aideMemoireDrafts.forEach((draft) => {
      draftMap.set(`${draft.update_source}:${draft.update_ref}`, draft)
    })

    return draftMap
  }, [aideMemoireDrafts])


  const latestUpdate = updates.length > 0 ? updates[0] : null
  const primaryPhoto = photos[0] ?? null
  const expandedPhotos = photos.slice(1)

  const physicalProgress = useMemo(
    () => clampPercent(project?.physical_accomplishment),
    [project],
  )
  const resolvedFinancialAccomplishment = useMemo(
    () => resolveProjectFinancialAccomplishment(project, updates),
    [project, updates],
  )



  const financialProgress = useMemo(
    () => clampPercent(resolvedFinancialAccomplishment),
    [resolvedFinancialAccomplishment],
  )

  const displayStatus = getProjectDisplayStatus(project)
  const varianceInfo = getTargetPhysicalInfo(project)
  const computedRiskLevel = getPmsRiskLevel((project || {}) as Record<string, any>)
  const normalizedHeroRisk = String(computedRiskLevel ?? '').trim().toLowerCase()
  const heroRiskLabel =
    !normalizedHeroRisk || normalizedHeroRisk === 'none' || normalizedHeroRisk === 'no risk'
      ? 'No Risk'
      : computedRiskLevel
  const heroRiskTone = normalizedHeroRisk.includes('high')
    ? 'high'
    : normalizedHeroRisk.includes('moderate') || normalizedHeroRisk.includes('medium')
      ? 'moderate'
      : normalizedHeroRisk.includes('low')
        ? 'low'
        : 'none'
  const heroVarianceTone = varianceInfo.className === 'behind'
    ? 'negative'
    : varianceInfo.className === 'ahead'
      ? 'positive'
      : 'neutral'
  const heroLocation = [
    toLocationTitleCase(project?.barangay),
    toLocationTitleCase(project?.municipality),
    toLocationTitleCase(project?.province),
  ]
    .filter(Boolean)
    .join(', ') || 'Location Not Available'
  const canUpdateCurrentProject = project ? canUpdateProject(project, auth) : false
  const resumableUpdateDraft = canUpdateCurrentProject &&
    latestWorkingUpdateDraft?.projectId === id &&
    latestWorkingUpdateDraft?.ownerId === String(auth?.user?.id || auth?.profile?.id || '').trim()
    ? latestWorkingUpdateDraft : null
  const canEditCurrentProject = project ? canEditProjectRecord(project, auth) : false

  async function generateProjectBriefer() {
    if (!project || generatingProjectBriefer) return

    setGeneratingProjectBriefer(true)

    try {
      const latestUpdateForBriefer = (latestUpdate || null) as ProjectBrieferUpdate | null
      const assignedNames: string[] = []

      if (navigator.onLine) {
        const assignmentsResult = await supabase
          .from('po_engineer_lgu_assignments')
          .select('user_id, province, municipality, is_active')
          .eq('is_active', true)

        if (!assignmentsResult.error) {
          const projectProvince = getCanonicalProjectProvinceOrHuc(
            project.province,
            project.municipality,
          )
          const projectLgu = getCanonicalProjectLgu(
            project.province,
            project.municipality,
          )

          const matchingAssignments = (assignmentsResult.data || []).filter((assignment: any) => {
            const assignmentProvince = canonicalizeRegion10ProvinceOrHuc(
              assignment.province,
            )
            const assignmentLgu = canonicalizeRegion10Lgu(
              assignment.municipality,
              assignmentProvince,
            )

            return (
              assignment.is_active !== false &&
              sameComparisonText(projectProvince, assignmentProvince) &&
              sameComparisonText(projectLgu, assignmentLgu)
            )
          })

          const profileIds = Array.from(
            new Set(
              matchingAssignments
                .map((assignment: any) => String(assignment.user_id ?? '').trim())
                .filter(Boolean),
            ),
          )

          if (profileIds.length > 0) {
            const profilesResult = await supabase
              .from('profiles')
              .select('id, full_name, email')
              .in('id', profileIds)

            if (!profilesResult.error) {
              ;(profilesResult.data || []).forEach((profile: any) => {
                const name = getBrieferProfileName(profile, profile.id)
                if (name) assignedNames.push(name)
              })
            }
          }
        }

        if (assignedNames.length === 0 && latestUpdateForBriefer?.engineer_id) {
          const updateEngineerResult = await supabase
            .from('profiles')
            .select('id, full_name, email')
            .eq('id', latestUpdateForBriefer.engineer_id)
            .maybeSingle()

          if (!updateEngineerResult.error && updateEngineerResult.data) {
            const name = getBrieferProfileName(
              updateEngineerResult.data,
              latestUpdateForBriefer.engineer_id,
            )
            if (name) assignedNames.push(name)
          }
        }
      }

      const uniqueAssignedNames = Array.from(
        new Map(
          assignedNames
            .map((name) => formatBrieferEngineerName(name))
            .filter(Boolean)
            .map((name) => [normalizeComparisonText(name), name]),
        ).values(),
      )

      await generateProjectBrieferPdf(project, {
        generatedBy:
          String(auth.profile?.full_name || auth.profile?.email || 'PMS10 User').trim(),
        generatedAt: new Date(),
        assignedEngineer:
          uniqueAssignedNames.join(', ') || 'No assigned engineer recorded',
        latestUpdate: latestUpdateForBriefer,
      })
    } catch (error) {
      console.error('Unable to generate Project Briefer.', error)
      alert('Unable to generate the Project Briefer. Please try again.')
    } finally {
      setGeneratingProjectBriefer(false)
    }
  }

  async function handleDelete() {
    if (!id || deletingProject) return

    if (!isAdmin) {
      alert('You are not allowed to delete projects.')
      return
    }

    if (!navigator.onLine) {
      alert('Deleting projects is not allowed while offline.')
      return
    }

    const linked = Boolean(String(project?.subaybayan_project_code || '').trim())
    const confirmed = window.confirm(
      'Permanently delete this project from PMS10? Its updates, photo records, follow-ups and registered documents will also be removed. External documents and SubayBAYAN source archives will remain.'
      + (linked ? '\n\nSubayBAYAN itself is not changed. A future import may recreate this project.' : ''),
    )
    if (!confirmed) return
    setDeletingProject(true)

    try {
      const { data: verified, error: verifyError } = await supabase.rpc('pms10_admin_security_status')
      if (verifyError || !verified) throw new Error(verifyError?.message || 'Verify your authenticator in Admin Security before deleting projects.')

      const photoPaths = await getProjectPhotoStoragePaths(id)
      // Delete the parent in one transaction; related database rows cascade.
      const { data: deleted, error } = await supabase
        .from('projects')
        .delete()
        .eq('id', id)
        .select('id')
        .maybeSingle()
      if (error || !deleted) throw new Error(error?.message || 'The project was not deleted. Check your access and Admin Security.')

      let cleanupWarning = ''
      try {
        await removeDeletedProjectPhotoFiles(photoPaths)
      } catch (error) {
        console.warn('Project deleted; photo storage cleanup failed.', error)
        cleanupWarning = ' Some uploaded photo files could not be cleaned up.'
      }
      try {
        await offlineDb.projects.delete(id)
        await refreshSharedProjects({ force: true })
      } catch (error) {
        console.warn('Project deleted; local cache refresh failed.', error)
      }

      alert('Project deleted successfully.' + cleanupWarning)
      navigate('/projects')
    } catch (error: any) {
      console.error(error)
      alert(error?.message || 'Unable to delete project. Please try again.')
    } finally {
      setDeletingProject(false)
    }
  }

  function goBackToProjects() {
    // Explicit registry action: this button must always return to the
    // Project Registry, regardless of the browser's previous page.
    navigate('/projects')
  }

  function goToEditProject() {
    if (!id) return
    navigate(`/projects/${id}/edit`)
  }

  function goToAddUpdate() {
    if (!id) return
    navigate(`/projects/${id}/updates`)
  }

  const recentAideFiles = useMemo(() => {
    const cloud = dataSource === 'online'
      ? (cloudAideDocuments || []).filter((document) => document.project_id === id && document.file_url)
      : []
    const cloudIds = new Set(cloud.map((document) => document.id))
    const local = localAideDocuments.filter((document) =>
      document.project_id === id && (
        dataSource !== 'online' ||
        cloudAideDocuments === null ||
        String(document.sync_status).toLowerCase() !== 'synced' ||
        !document.cloud_document_id
      ) && (!document.cloud_document_id || !cloudIds.has(document.cloud_document_id)),
    )
    return [
      ...cloud.map((document) => ({
        kind: 'cloud' as const, document, time: document.generated_at || document.uploaded_at || '',
      })),
      ...local.map((document) => ({
        kind: 'local' as const, document, time: document.generated_at || '',
      })),
    ].sort((a, b) => (Date.parse(b.time) || 0) - (Date.parse(a.time) || 0) ||
      b.document.id.localeCompare(a.document.id)).slice(0, AIDE_MEMOIRE_FILE_LIMIT)
  }, [cloudAideDocuments, dataSource, id, localAideDocuments])

  function openCloudAideMemoire(document: CloudAideMemoireDocument) {
    const url = String(document.file_url || '').trim()
    if (!url) return
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  function openAideFile(file: (typeof recentAideFiles)[number]) {
    if (!id) return
    if (file.kind === 'cloud') {
      openCloudAideMemoire(file.document)
      return
    }
    if (file.document.format === 'pdf') {
      const params = new URLSearchParams({
        documentId: file.document.id,
        from: 'details',
        returnTo: `/projects/${id}`,
      })

      navigate(`/projects/${id}/aide-memoire/pdf?${params.toString()}`)
      return
    }

    const url = URL.createObjectURL(aideMemoireDocumentToBlob(file.document))
    const link = window.document.createElement('a')
    link.href = url
    link.download = file.document.file_name || 'Aide_Memoire.docx'
    window.document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  function goToMap() {
    if (!id) return
    navigate(`/map?projectId=${encodeURIComponent(id)}&from=details`)
  }

  const subayCode = project ? getDisplayValue(project.subaybayan_project_code, '') : ''

  async function handleCopySubayCode() {
    if (!subayCode) return

    try {
      await navigator.clipboard.writeText(subayCode)
      setCopiedSubayCode(true)
      window.setTimeout(() => setCopiedSubayCode(false), 1400)
    } catch {
      window.prompt('Copy SubayBAYAN Project Code:', subayCode)
    }
  }

  if (loading) {
    return (
      <div className="pd-page">
        <div className="pd-loading-state">
          <h2>Loading project details...</h2>
          <p>Please wait while the project record is being prepared.</p>
        </div>
      </div>
    )
  }

  if (accessDenied) {
    return (
      <div className="pd-page">
        <div className="pd-empty-state">
          <h2>Project access restricted</h2>
          <p>
            This project is outside your assigned Area of Responsibility. Please
            contact the system administrator if access is needed.
          </p>
          <button type="button" className="pd-secondary-btn" onClick={goBackToProjects}>
            Back to Projects
          </button>
        </div>
      </div>
    )
  }

  if (!project) {
    return (
      <div className="pd-page">
        <div className="pd-empty-state">
          <h2>Project not found</h2>
          <p>
            This project is not available in the offline cache. Open it once while online
            before using it offline.
          </p>
          <button type="button" className="pd-secondary-btn" onClick={goBackToProjects}>
            Back to Projects
          </button>
        </div>
      </div>
    )
  }

  const aideDialog = id && aideGenerationRequest && (
    <AideMemoireGenerationDialog
      open
      projectId={id}
      updateRef={aideGenerationRequest.updateRef}
      source={aideGenerationRequest.source}
      inspectionDate={aideGenerationRequest.inspectionDate}
      returnTo={`/projects/${id}`}
      onClose={() => setAideGenerationRequest(null)}
      onGenerated={async () => {
        await loadAideMemoireDrafts()
        if (navigator.onLine) await loadCloudAideMemoireDocuments()
      }}
    />
  )

  if (isDesktopViewport) {
    return (
      <div className="pd-page">
        <DesktopProjectDetails
          key={String(project.id)}
          project={project}
          projectId={String(project.id)}
          location={heroLocation}
          program={formatFundingDisplay(project)}
          fundingYear={formatFundingYear(project.funding_year)}
          projectCode={subayCode}
          copiedCode={copiedSubayCode}
          status={displayStatus}
          riskLabel={heroRiskTone === 'none' ? 'No Risk' : `${heroRiskLabel} Risk`}
          riskTone={heroRiskTone}
          officialCost={getOfficialProjectCost(project)}
          offline={dataSource === 'offline'}
          updates={updates}
          localAideRecords={aideDraftByUpdate}
          files={recentAideFiles.map((file) => ({
            id: `${file.kind}:${file.document.id}`,
            name: getDisplayValue(file.document.file_name, 'Aide Memoire'),
            format: String(file.kind === 'cloud' ? file.document.document_format || 'File' : file.document.format).toUpperCase(),
            date: file.time,
            detail: `${formatAideSavedTime(file.time)}${file.kind === 'local' ? ' · On this device'
              : file.document.generated_by_name ? ` · ${file.document.generated_by_name}` : ''}`,
            open: () => openAideFile(file),
            removal: file.kind === 'cloud' ? {
              kind: 'document' as const,
              id: file.document.id,
              label: getDisplayValue(file.document.file_name, 'Aide Memoire'),
              aideMemoireId: file.document.aide_memoire_id,
              documentFormat: file.document.document_format,
              generatedAt: file.document.generated_at,
            } : undefined,
          }))}
          fileLimit={AIDE_MEMOIRE_FILE_LIMIT}
          photos={photos}
          photosHaveMore={photoPage.hasMore}
          photosLoading={photosLoading}
          photoError={photoPageError}
          draft={resumableUpdateDraft}
          onBack={goBackToProjects}
          onCopyCode={() => void handleCopySubayCode()}
          onNewUpdate={canUpdateCurrentProject ? goToAddUpdate : undefined}
          onResumeDraft={resumableUpdateDraft ? resumeLatestUpdateDraft : undefined}
          onEdit={canEditCurrentProject && dataSource === 'online' ? goToEditProject : undefined}
          onRemoveItem={isAdmin && dataSource === 'online' ? handleRemoveProjectItem : undefined}
          onDelete={isAdmin && dataSource === 'online' ? () => void handleDelete() : undefined}
          onMap={goToMap}
          onBriefer={() => void generateProjectBriefer()}
          generatingBriefer={generatingProjectBriefer}
          onLoadPhotos={() => void loadMorePhotos()}
          onGenerateAide={canUpdateCurrentProject ? (updateRef, source, inspectionDate) => {
            setAideGenerationRequest({ updateRef, source, inspectionDate })
          } : undefined}
        />
        {aideDialog}
      </div>
    )
  }

  return (
    <div className={`pd-page ${isHeroCompact ? 'is-pd-scrolled' : ''}`}>
      <header className="pd-hero pd-unified-hero">
        <div className="pd-unified-hero-content">
          <p className="pd-unified-hero-eyebrow">Project Details</p>
          <h1
            className={`pd-unified-hero-title ${getDetailsHeroTitleSizeClass(project?.project_name)}`}
            title={getDisplayValue(project.project_name, 'Untitled Project')}
          >
            {getDisplayValue(project.project_name, 'Untitled Project')}
          </h1>

          <p className="pd-unified-hero-location" aria-label="Project location">
            {heroLocation}
          </p>

          <p className="pd-unified-hero-monitoring" aria-label="Project status, variance, and risk">
            <span className="pd-unified-hero-monitoring__value pd-unified-hero-monitoring__status">
              {displayStatus}
            </span>
            <span className="pd-unified-hero-monitoring__separator" aria-hidden="true">•</span>
            <span
              className="pd-unified-hero-monitoring__value pd-unified-hero-monitoring__variance"
              data-tone={heroVarianceTone}
            >
              {varianceInfo.compactLabel}
            </span>
            <span className="pd-unified-hero-monitoring__separator" aria-hidden="true">•</span>
            <span
              className="pd-unified-hero-monitoring__value pd-unified-hero-monitoring__risk"
              data-tone={heroRiskTone}
            >
              {heroRiskLabel}
            </span>
          </p>
        </div>
      </header>

      {dataSource === 'offline' && (
        <div className="pd-offline-banner">
          <strong>Offline Mode:</strong> You are viewing cached project details. Online
          photo gallery is unavailable while offline.
        </div>
      )}

      <section className="pd-summary-grid">
        <article className="pd-summary-card">
          <span>Physical</span>
          <strong>{formatPercent(project.physical_accomplishment)}</strong>
          <div className="pd-progress-track">
            <div className="pd-progress-fill" style={{ width: `${physicalProgress}%` }} />
          </div>
        </article>

        <article className="pd-summary-card">
          <span>Financial</span>
          <strong>{formatPercent(resolvedFinancialAccomplishment)}</strong>
          <div className="pd-progress-track">
            <div
              className="pd-progress-fill pd-progress-fill-financial"
              style={{ width: `${financialProgress}%` }}
            />
          </div>
        </article>

        <article className="pd-summary-card">
          <span>Project Cost</span>
          <strong className="pd-cost-value">{formatCurrency(getOfficialProjectCost(project))}</strong>
        </article>

        <article className="pd-summary-card">
          <span>Last Inspection</span>
          <strong className="pd-date-value">{formatDate(latestUpdate?.inspection_date || project.last_inspection_date)}</strong>
        </article>
      </section>

      <main className="pd-content-grid">
        <div className="pd-main-column">
          <section className="pd-card">
            <div className="pd-section-header">
              <div>
                <p className="pd-section-eyebrow">Overview</p>
                <h2>Project Information</h2>
              </div>
            </div>

            <div className="pd-info-grid">
              {subayCode && (
                <div className="pd-info-item pd-subay-info-item">
                  <span>SubayBAYAN Project Code</span>
                  <div className="pd-subay-info-value">
                    <strong>{subayCode}</strong>
                    <button
                      type="button"
                      className="pd-subay-info-copy"
                      onClick={handleCopySubayCode}
                      aria-label="Copy SubayBAYAN project code"
                      title="Copy SubayBAYAN project code"
                    >
                      <IconCopy />
                    </button>
                    {copiedSubayCode && <small>Copied</small>}
                  </div>
                </div>
              )}

              <div className="pd-info-item">
                <span>Project Type</span>
                <strong>{getDisplayValue(project.project_type)}</strong>
              </div>

              <div className="pd-info-item">
                <span>Funding Year</span>
                <strong>{formatFundingYear(project.funding_year)}</strong>
              </div>

              <div className="pd-info-item">
                <span>Funding Source</span>
                <strong>{formatFundingDisplay(project)}</strong>
              </div>

              <div className="pd-info-item pd-official-financial-field">
                <span>Official Disbursement (SubayBAYAN)</span>
                <strong>{project.disbursement_amount == null ? 'Not reported' : formatCurrency(project.disbursement_amount)}</strong>
              </div>

              <div className="pd-info-item pd-official-financial-field">
                <span>Funds Reversion (SubayBAYAN)</span>
                <strong>{project.reverted_funds == null ? 'Not reported' : formatCurrency(project.reverted_funds)}</strong>
                <small>Officially reverted amount; tracked separately from disbursements.</small>
              </div>

              <div className="pd-info-item">
                <span>Implementing Office</span>
                <strong>{getDisplayValue(project.implementing_office)}</strong>
              </div>

              <div className="pd-info-item">
                <span>Contractor</span>
                <strong>{getDisplayValue(project.contractor)}</strong>
              </div>

              <div className="pd-info-item">
                <span>Start Date</span>
                <strong>{formatDate(project.start_date)}</strong>
              </div>

              <div className="pd-info-item">
                <span>Target Completion</span>
                <strong>{formatDate(project.target_completion_date)}</strong>
              </div>

              <div className="pd-info-item">
                <span>Contract Expiry</span>
                <strong>{formatDate(project.contract_expiration_date)}</strong>
              </div>

              <div className="pd-info-item">
                <span>Revised Expiry</span>
                <strong>{formatDate(project.revised_contract_expiration_date)}</strong>
              </div>
            </div>

            <div className="pd-description-box">
              <span>Description</span>
              <p>{getDisplayValue(project.description, 'No project description encoded.')}</p>
            </div>
          </section>

          <section className="pd-card">
            <div className="pd-section-header">
              <div>
                <p className="pd-section-eyebrow">Latest Inspection</p>
                <h2>Latest Update</h2>
              </div>

              {latestUpdate && (
                <span className="pd-section-chip">
                  {formatDate(latestUpdate.inspection_date)}
                </span>
              )}
            </div>

            {latestUpdate ? (
              <div className="pd-latest-update">
                <div className="pd-info-grid">
                  <div className="pd-info-item">
                    <span>Inspection Date</span>
                    <strong>{formatDate(latestUpdate.inspection_date)}</strong>
                  </div>

                  <div className="pd-info-item">
                    <span>Physical</span>
                    <strong>{formatPercent(latestUpdate.physical_accomplishment)}</strong>
                  </div>

                  <div className="pd-info-item">
                    <span>Financial</span>
                    <strong>{formatPercent(latestUpdate.financial_accomplishment)}</strong>
                  </div>

                  <div className="pd-info-item">
                    <span>Risk Level</span>
                    <strong>{computedRiskLevel === 'None' ? 'None' : getDisplayValue(latestUpdate.risk_level)}</strong>
                  </div>

                  <div className="pd-info-item">
                    <span>Inspection GPS</span>
                    <strong>
                      {getDisplayValue(latestUpdate.inspection_latitude)},{' '}
                      {getDisplayValue(latestUpdate.inspection_longitude)}
                    </strong>
                  </div>

                  <div className="pd-info-item">
                    <span>Remarks</span>
                    <strong>{getDisplayValue(latestUpdate.remarks)}</strong>
                  </div>
                </div>

                <div className="pd-note-grid">
                  <div className="pd-note-box">
                    <span>Issues / Findings</span>
                    <p>{getDisplayValue(latestUpdate.issues, 'No issues encoded.')}</p>
                  </div>

                  <div className="pd-note-box">
                    <span>Recommendations</span>
                    <p>
                      {getDisplayValue(
                        latestUpdate.recommendations,
                        'No recommendations encoded.',
                      )}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="pd-empty-inline">
                No inspection update has been encoded for this project yet.
              </div>
            )}
          </section>

          <section className="pd-card">
            <div className="pd-section-header">
              <div>
                <p className="pd-section-eyebrow">Location</p>
                <h2>Project Site</h2>
              </div>
            </div>

            <div className="pd-info-list">
              <div>
                <span>Province</span>
                <strong>{getDisplayValue(project.province)}</strong>
              </div>

              <div>
                <span>Municipality / City</span>
                <strong>{getDisplayValue(project.municipality)}</strong>
              </div>

              <div>
                <span>Barangay</span>
                <strong>{getDisplayValue(project.barangay)}</strong>
              </div>

              <div>
                <span>Coordinates</span>
                <strong>
                  {getDisplayValue(project.latitude)}, {getDisplayValue(project.longitude)}
                </strong>
              </div>
            </div>
          </section>

        </div>

        <aside className="pd-side-column">
          <section className="pd-card">
            <div className="pd-section-header">
              <div>
                <p className="pd-section-eyebrow">Photos</p>
                <h2>Photo Gallery</h2>
              </div>

              <span className="pd-section-chip">{photos.length}{photoPage.hasMore ? '+' : ''} photos</span>
            </div>

            {dataSource === 'offline' ? (
              <div className="pd-empty-inline">
                Online photo gallery is not available while offline. Newly captured offline
                photos can be viewed from the Offline Sync page before syncing.
              </div>
            ) : !primaryPhoto ? (
              <div className="pd-empty-inline">No photos uploaded yet.</div>
            ) : (
              <div className="pd-photo-holder">
                <button
                  type="button"
                  className="pd-feature-photo-card"
                  style={{
                    backgroundImage: `linear-gradient(180deg, rgba(15, 23, 42, 0.02), rgba(15, 23, 42, 0.9)), url("${getDriveImagePreviewUrl(primaryPhoto.photo_url)}")`,
                  }}
                  onClick={() => setPhotosExpanded((current) => !current)}
                  aria-expanded={photosExpanded}
                >
                  <div className="pd-feature-photo-overlay">
                    <div>
                      <strong>
                        {getDisplayValue(primaryPhoto.caption, 'Latest project photo')}
                      </strong>
                      <span>{formatDate(primaryPhoto.uploaded_at)}</span>
                    </div>

                    <span className="pd-photo-expand-pill">
                      {photosExpanded
                        ? 'Hide Photos'
                        : photoPage.hasMore
                          ? 'View More Photos'
                          : expandedPhotos.length > 0
                            ? `View ${expandedPhotos.length} More`
                          : 'Latest Photo Only'}
                    </span>
                  </div>
                </button>

                {photosExpanded && (
                  <div className="pd-photo-expanded-panel">
                    <div className="pd-photo-expanded-header">
                      <div>
                        <h3>Latest Additional Photos</h3>
                        <p>Photos are listed from newest to oldest.</p>
                      </div>

                      <button
                        type="button"
                        className="pd-photo-collapse-btn"
                        onClick={() => setPhotosExpanded(false)}
                      >
                        Collapse
                      </button>
                    </div>

                    {expandedPhotos.length === 0 ? (
                      <div className="pd-empty-inline">
                        The latest photo is already displayed in the main photo holder.
                      </div>
                    ) : (
                      <div className="pd-photo-grid">
                        {expandedPhotos.map((photo) => (
                          <a
                            key={photo.id}
                            className="pd-photo-card"
                            href={getDriveImageOpenUrl(photo.photo_url)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <div
                              className="pd-photo-card-image"
                              style={{
                                backgroundImage: `url("${getDriveImagePreviewUrl(photo.photo_url, 480)}")`,
                              }}
                            />

                            <div className="pd-photo-card-body">
                              <strong>{getDisplayValue(photo.caption, 'Project photo')}</strong>
                              <span>{formatDate(photo.uploaded_at)}</span>
                            </div>
                          </a>
                        ))}
                      </div>
                    )}
                    {photoPageError && <p role="status">{photoPageError}</p>}
                    {photoPage.hasMore && (
                      <button
                        type="button"
                        className="pd-photo-collapse-btn"
                        onClick={() => void loadMorePhotos()}
                        disabled={photosLoading}
                      >
                        {photosLoading ? 'Loading Photos…' : 'Load More Photos'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
          <section className="pd-card pd-aide-cloud-card">
            <div className="pd-section-header">
              <div>
                <p className="pd-section-eyebrow">Documents</p>
                <h2>Aide Memoire Files</h2>
              </div>

              <span className="pd-section-chip">{recentAideFiles.length} / {AIDE_MEMOIRE_FILE_LIMIT} files</span>
            </div>

            {recentAideFiles.length === 0 ? (
              <div className="pd-empty-inline">
                {dataSource === 'offline'
                  ? 'No Aide Memoire files saved on this device.'
                  : 'No Aide Memoire files have been generated for this project yet.'}
              </div>
            ) : (
              <div className="pd-aide-file-list">
                {recentAideFiles.map((file) => (
                  <button
                    type="button"
                    className={`pd-aide-file-row ${file.kind === 'local' ? 'is-local' : ''}`}
                    key={`${file.kind}:${file.document.id}`}
                    onClick={() => openAideFile(file)}
                  >
                    <span className="pd-aide-file-format">
                      {String(file.kind === 'cloud' ? file.document.document_format || 'FILE' : file.document.format).toUpperCase()}
                    </span>

                    <span className="pd-aide-file-copy">
                      <strong>{getDisplayValue(file.document.file_name, 'Aide Memoire')}</strong>
                      <small>
                        {formatAideSavedTime(file.time)}
                        {file.kind === 'local' ? ' · On this device' :
                          file.document.generated_by_name ? ` · ${file.document.generated_by_name}` : ''}
                      </small>
                    </span>

                    <span className="pd-aide-file-open">{file.kind === 'local' && file.document.format === 'docx' ? 'Download' : 'Open'}</span>
                  </button>
                ))}
              </div>
            )}
            {resumableUpdateDraft && (
              <div className="pd-aide-file-list">
                <button type="button" className="pd-aide-file-row is-local" onClick={resumeLatestUpdateDraft}>
                  <span className="pd-aide-file-format">Draft</span>
                  <span className="pd-aide-file-copy">
                    <strong>Latest Update Draft</strong>
                    <small>Saved on this device{resumableUpdateDraft.updatedAt ? ` · ${formatDate(resumableUpdateDraft.updatedAt)}` : ''}</small>
                    {resumableUpdateDraft.inspectionDate && <small>Update date {formatDate(resumableUpdateDraft.inspectionDate)}</small>}
                  </span>
                  <span className="pd-aide-file-open">Resume Draft</span>
                </button>
              </div>
            )}
          </section>

          <section className="pd-history-pill-section" aria-label="Update history">
            <button
              type="button"
              className={`pd-history-pill ${updates.length === 0 ? 'is-empty' : ''}`}
              onClick={() => {
                if (updates.length > 0) setHistoryOpen(true)
              }}
              disabled={updates.length === 0}
              aria-haspopup="dialog"
            >
              <span className="pd-history-pill-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <path d="M12 7v5l3 2" />
                  <path d="M4.9 4.9A10 10 0 1 1 2 12" />
                  <path d="M2 5v7h7" />
                </svg>
              </span>

              <span className="pd-history-pill-copy">
                <strong>
                  {updates.length === 0
                    ? 'No Update History'
                    : `Latest ${updates.length} Update${updates.length === 1 ? '' : 's'}`}
                </strong>
                <small>
                  {updates.length === 0
                    ? 'No inspection records available'
                    : 'Tap to view compact history'}
                </small>
              </span>

              {updates.length > 0 && (
                <>
                  <span className="pd-history-pill-count">{updates.length}</span>
                  <span className="pd-history-pill-chevron" aria-hidden="true">›</span>
                </>
              )}
            </button>
          </section>

        </aside>
      </main>

      {portalReady && historyOpen
        ? createPortal(
            <div
              className="pd-history-modal-layer"
              role="presentation"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) setHistoryOpen(false)
              }}
            >
              <section
                className="pd-history-modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="pd-history-modal-title"
                onMouseDown={(event) => event.stopPropagation()}
              >
                <header className="pd-history-modal-header">
                  <div>
                    <p>History</p>
                    <h2 id="pd-history-modal-title">
                      Latest {updates.length} Update{updates.length === 1 ? '' : 's'}
                    </h2>
                  </div>

                  <button
                    type="button"
                    className="pd-history-modal-close"
                    aria-label="Close update history"
                    onClick={() => setHistoryOpen(false)}
                  >
                    ×
                  </button>
                </header>

                <div className="pd-history-modal-list">
                  {updates.map((update, index) => {
                    const updateReference = String(
                      update.local_id || update.online_update_id || update.id || '',
                    )
                    const updateSource =
                      update.is_offline || update.local_id ? 'offline' : 'online'
                    const aideDraft = aideDraftByUpdate.get(
                      `${updateSource}:${updateReference}`,
                    )

                    return (
                      <details key={update.id} className="pd-history-modal-item">
                        <summary>
                          <span className="pd-history-modal-number">{index + 1}</span>

                          <span className="pd-history-modal-summary-copy">
                            <strong>{formatDate(update.inspection_date)}</strong>
                            <small>
                              Physical {formatPercent(update.physical_accomplishment)} · Financial{' '}
                              {formatPercent(update.financial_accomplishment)}
                            </small>
                          </span>

                          <span
                            className={`pd-risk-badge pd-risk-${normalizeClassName(
                              computedRiskLevel === 'None' ? 'None' : update.risk_level,
                            )}`}
                          >
                            {computedRiskLevel === 'None'
                              ? 'None'
                              : getDisplayValue(update.risk_level, 'No Risk')}
                          </span>
                        </summary>

                        <div className="pd-history-modal-item-body">
                          <div className="pd-history-modal-note">
                            <span>Issues / Findings</span>
                            <p>{getDisplayValue(update.issues, 'No issues encoded.')}</p>
                          </div>

                          <div className="pd-history-modal-note">
                            <span>Recommendations</span>
                            <p>
                              {getDisplayValue(
                                update.recommendations,
                                'No recommendations encoded.',
                              )}
                            </p>
                          </div>

                          <div className="pd-history-modal-note">
                            <span>Remarks</span>
                            <p>{getDisplayValue(update.remarks, 'No remarks encoded.')}</p>
                          </div>

                          {canUpdateCurrentProject && updateReference && (
                            <div className="pd-history-modal-actions">
                              {aideDraft && (
                                <small>
                                  Aide Memoire: {aideDraft.status === 'final' ? 'Ready' : 'Draft Saved'}
                                </small>
                              )}

                              <button
                                type="button"
                                onClick={() => {
                                  setHistoryOpen(false)
                                  setAideGenerationRequest({
                                    updateRef: updateReference,
                                    source: updateSource === 'offline' ? 'offline' : 'online',
                                    inspectionDate: update.inspection_date || undefined,
                                  })
                                }}
                              >
                                {aideDraft ? 'Open Aide Memoire' : 'Generate Aide Memoire'}
                              </button>
                            </div>
                          )}
                        </div>
                      </details>
                    )
                  })}
                </div>
              </section>
            </div>,
            document.body,
          )
        : null}

      {portalReady && isHeroCompact
        ? createPortal(
            <div className="pd-viewport-titlebar" aria-hidden="true">
              <h1>{getDisplayValue(project.project_name, 'Untitled Project')}</h1>
            </div>,
            document.body,
          )
        : null}

      {aideDialog}

      <ActionMenu
        ariaLabel="Project actions"
        launcherLabel="Project actions"
        items={[
          {
            id: 'new-update',
            label: 'New Update',
            icon: <IconUpdate />,
            tone: 'accent',
            hidden: !canUpdateCurrentProject,
            onSelect: goToAddUpdate,
          },
          {
            id: 'continue-update',
            label: 'Continue Update',
            icon: <IconContinue />,
            tone: 'primary',
            hidden: !resumableUpdateDraft,
            onSelect: resumeLatestUpdateDraft,
          },
          {
            id: 'latest-aide',
            label: 'Latest Aide Memoire',
            icon: <IconPdf />,
            tone: 'document',
            hidden: !recentAideFiles.length,
            onSelect: () => {
              const latest = recentAideFiles[0]
              if (latest) openAideFile(latest)
            },
          },
          {
            id: 'map',
            label: 'GIS Map',
            icon: <IconMap />,
            tone: 'primary',
            onSelect: goToMap,
          },
          {
            id: 'edit',
            label: 'Edit Project',
            icon: <IconEdit />,
            tone: 'primary',
            hidden: !canEditCurrentProject || dataSource !== 'online',
            onSelect: goToEditProject,
          },
          {
            id: 'project-report',
            label: generatingProjectBriefer ? 'Preparing Project Briefer…' : 'Generate Project Briefer',
            icon: <IconPdf />,
            tone: 'document',
            disabled: generatingProjectBriefer,
            onSelect: () => void generateProjectBriefer(),
          },
          {
            id: 'delete',
            label: deletingProject ? 'Deleting Project…' : 'Delete Project',
            disabled: deletingProject,
            icon: <IconDelete />,
            tone: 'danger',
            hidden: !isAdmin || dataSource !== 'online',
            onSelect: () => void handleDelete(),
          },
          {
            id: 'back',
            label: 'Back to Projects',
            icon: <IconBack />,
            tone: 'neutral',
            onSelect: goBackToProjects,
          },
        ]}
      />
    </div>
  )
}
