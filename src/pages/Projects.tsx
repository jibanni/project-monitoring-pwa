import {
  useEffect,
  useMemo,
  useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { offlineDb } from '../lib/offlineDb'
import { useSharedProjects } from '../lib/projectDataCache'
import { useAuth } from '../context/AuthContext'
import { useDesktopViewport } from '../hooks/useDesktopViewport'
import DesktopProjectRegistry from '../components/DesktopProjectRegistry'
import type { DesktopRegistryRow } from '../components/DesktopProjectRegistry'
import { getRegistryPhysical } from '../utils/projectRegistryDesktop'
import { getLatestSubayMonthlyUpdate } from '../utils/subayMonthlyUpdate'
import { getPmsHighRiskCauses } from '../utils/highRiskReasons'
import { readPageView, writePageView } from '../lib/pageViewMemory'
import ActionMenu, { type ActionMenuItem } from '../components/ActionMenu'
import MultiSelectFilter from '../components/MultiSelectFilter'
import SingleSelectFilter from '../components/SingleSelectFilter'
import { matchesMultiFilter, normalizeMultiFilterValue } from '../utils/multiFilter'
import { getOfficialProjectCost, getTargetPhysicalInfo } from '../utils/projectVariance'
import { isPlaceholderProjectTitle } from '../utils/projectMetricEligibility'
import { canUpdateProject as canUpdateProjectByAor, filterProjectsByAor, getCanonicalRole } from '../utils/aorAccess'
import '../styles/projects.css'
import '../styles/unifiedFilters.css'
import '../styles/projectRegistryDesktopPolish.css'
import '../styles/filterUniformityV6.css'
import { getPmsProjectStatus, getPmsRiskLevel } from '../utils/projectStatus'
import { getProjectFundingProgram } from '../utils/program'
import {
  getCanonicalProjectLgu,
  getCanonicalProjectProvinceOrHuc,
} from '../data/region10Directory'

type ProjectRow = {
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
  physical_accomplishment: number | string | null
  financial_accomplishment: number | string | null
  risk_level: string | null
  last_inspection_date: string | null
  target_physical_accomplishment?: number | string | null
  target_physical_as_of?: string | null
  target_physical_source?: string | null
  contract_expiration_date?: string | null
  has_contract_modification?: boolean | string | null
  contract_modification_type?: string | null
  revised_project_cost?: number | string | null
  revised_contract_expiration_date?: string | null
  updated_at: string | null
  subaybayan_project_code?: string | null
}

function textValue(value: unknown) {
  if (value === null || value === undefined) return ''
  return String(value).trim()
}

function toNumber(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0

  const parsed =
    typeof value === 'number'
      ? value
      : Number(String(value).replace(/,/g, '').trim())

  return Number.isFinite(parsed) ? parsed : 0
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

function formatCompactCurrency(value: unknown) {
  const amount = toNumber(value)
  const absAmount = Math.abs(amount)

  if (absAmount >= 1_000_000_000) {
    return `Php ${(amount / 1_000_000_000).toFixed(2)}B`
  }

  if (absAmount >= 1_000_000) {
    return `Php ${(amount / 1_000_000).toFixed(2)}M`
  }

  if (absAmount >= 1_000) {
    return `Php ${(amount / 1_000).toFixed(2)}K`
  }

  return formatCurrency(amount)
}

function formatPercent(value: unknown) {
  return `${toNumber(value).toFixed(0)}%`
}


function formatFundingYear(value: unknown) {
  const rawValue = textValue(value)

  if (!rawValue) return ''

  const cleanValue = rawValue.replace(/^FY\s*/i, '').trim()
  const yearNumber = Number(cleanValue)

  if (Number.isFinite(yearNumber)) {
    return `FY ${Math.trunc(yearNumber)}`
  }

  return rawValue.toUpperCase().startsWith('FY') ? rawValue : `FY ${rawValue}`
}

function formatFundingDisplay(project: ProjectRow) {
  const year = formatFundingYear(project.funding_year)
  const source = getProjectFundingProgram(project)

  if (year && source) return `${year} · ${source}`
  return year || source || 'No Program'
}

function getStatusClass(status: string | null) {
  const normalized = textValue(status).toLowerCase()

  if (normalized.includes('complete')) return 'completed'
  if (normalized.includes('ongoing')) return 'ongoing'
  if (normalized.includes('not')) return 'not-started'
  if (normalized.includes('delayed')) return 'delayed'
  if (normalized.includes('cancel')) return 'cancelled'
  if (normalized.includes('suspend')) return 'suspended'
  if (normalized.includes('terminate')) return 'terminated'

  return 'default'
}

function getRiskClass(risk: string | null) {
  const normalized = textValue(risk).toLowerCase()

  if (!normalized || normalized === 'none' || normalized.includes('no risk')) return 'none'
  if (normalized.includes('high')) return 'high'
  if (normalized.includes('moderate') || normalized.includes('medium')) {
    return 'moderate'
  }
  if (normalized.includes('low')) return 'low'

  return 'default'
}

function getRegistryStatus(project: ProjectRow) {
  return getPmsProjectStatus(project)
}

function getRegistryRisk(project: ProjectRow) {
  return getPmsRiskLevel(project)
}

function getProjectCardClass(risk: string | null) {
  const normalized = getRiskClass(risk)

  if (normalized === 'high') return 'project-list-row high-risk'
  if (normalized === 'moderate') return 'project-list-row moderate-risk'
  if (normalized === 'low') return 'project-list-row low-risk'
  if (normalized === 'none') return 'project-list-row none-risk'

  return 'project-list-row'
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
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M17.7 7.2A7.8 7.8 0 0 0 4.6 11h2.1a5.8 5.8 0 0 1 9.6-2.35L14 11h6V5l-2.3 2.2ZM6.3 16.8A7.8 7.8 0 0 0 19.4 13h-2.1a5.8 5.8 0 0 1-9.6 2.35L10 13H4v6l2.3-2.2Z" />
    </svg>
  )
}

function AddIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M11 5a1 1 0 1 1 2 0v6h6a1 1 0 1 1 0 2h-6v6a1 1 0 1 1-2 0v-6H5a1 1 0 1 1 0-2h6V5Z" />
    </svg>
  )
}

function ImportIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 4.5h14v3H5v-3Z" />
      <path d="M7 9h10v10.5H7V9Zm2 2v1.7h6V11H9Zm0 3.1v1.7h6v-1.7H9Z" />
      <path d="M12 2.75 15.25 6h-2v4h-2.5V6h-2L12 2.75Z" />
    </svg>
  )
}


function ViewIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 5.2c4.6 0 7.8 3.6 9 6.8-1.2 3.2-4.4 6.8-9 6.8S4.2 15.2 3 12c1.2-3.2 4.4-6.8 9-6.8Zm0 2C8.8 7.2 6.3 9.4 5.2 12c1.1 2.6 3.6 4.8 6.8 4.8s5.7-2.2 6.8-4.8C17.7 9.4 15.2 7.2 12 7.2Zm0 2.2a2.6 2.6 0 1 1 0 5.2 2.6 2.6 0 0 1 0-5.2Z" />
    </svg>
  )
}

function UpdateIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M17.7 6.3a7.9 7.9 0 0 0-12.9 3.4 1 1 0 0 0 1.92.58 5.9 5.9 0 0 1 9.55-2.62L14.9 9.03A.75.75 0 0 0 15.43 10H20a.75.75 0 0 0 .75-.75V4.68a.75.75 0 0 0-1.28-.53L17.7 6.3ZM6.3 17.7a7.9 7.9 0 0 0 12.9-3.4 1 1 0 1 0-1.92-.58 5.9 5.9 0 0 1-9.55 2.62l1.37-1.37A.75.75 0 0 0 8.57 14H4a.75.75 0 0 0-.75.75v4.57a.75.75 0 0 0 1.28.53L6.3 17.7Z" />
    </svg>
  )
}


export default function Projects() {
  const isDesktopViewport = useDesktopViewport()
  const navigate = useNavigate()
  const auth = useAuth() as any
  const isAdmin = Boolean(auth?.isAdmin)
  const role = getCanonicalRole(auth?.profile?.role)
  const isROEngineer = Boolean(auth?.isROEngineer) || role === 'RO Engineer'

  const {
    projects,
    loading,
    refreshing,
    errorMessage,
    refreshProjects,
  } = useSharedProjects<ProjectRow>()

  const rememberedView = readPageView('projects', {
    searchTerm: '',
    provinceFilter: '',
    municipalityFilter: '',
    programFilters: [],
    fundingYearFilters: [],
    programFilter: '',
    fundingYearFilter: '',
    statusFilter: '',
    riskFilter: '',
    filtersOpen: false,
  })

  const [searchTerm, setSearchTerm] = useState(rememberedView.searchTerm || '')
  const [provinceFilter, setProvinceFilter] = useState(rememberedView.provinceFilter || '')
  const [municipalityFilter, setMunicipalityFilter] = useState(rememberedView.municipalityFilter || '')
  const [programFilters, setProgramFilters] = useState<string[]>(
    normalizeMultiFilterValue(rememberedView.programFilters ?? rememberedView.programFilter),
  )
  const [fundingYearFilters, setFundingYearFilters] = useState<string[]>(
    normalizeMultiFilterValue(rememberedView.fundingYearFilters ?? rememberedView.fundingYearFilter),
  )
  const [statusFilter, setStatusFilter] = useState(rememberedView.statusFilter || '')
  const [riskFilter, setRiskFilter] = useState(rememberedView.riskFilter || '')
  const [isRegistryScrolled, setIsRegistryScrolled] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)

  useEffect(() => {
    writePageView('projects', {
      searchTerm,
      provinceFilter,
      municipalityFilter,
      programFilters,
      fundingYearFilters,
      statusFilter,
      riskFilter,
      filtersOpen,
    })
  }, [
    searchTerm,
    provinceFilter,
    municipalityFilter,
    programFilters,
    fundingYearFilters,
    statusFilter,
    riskFilter,
    filtersOpen,
  ])

  useEffect(() => {
    const cleanupKey = 'pms10:aide-wizard:legacy-drafts-cleared:v1'

    async function removeLegacyDrafts() {
      try {
        if (window.localStorage.getItem(cleanupKey) === 'done') return

        const legacyDrafts = await offlineDb.aide_memoires
          .where('status')
          .equals('draft')
          .toArray()

        const legacyDraftIds = legacyDrafts
          .filter((draft) => !String(draft.update_ref || '').startsWith('working-'))
          .map((draft) => draft.id)

        if (legacyDraftIds.length > 0) {
          await offlineDb.aide_memoires.bulkDelete(legacyDraftIds)
        }

        window.localStorage.setItem(cleanupKey, 'done')
      } catch (error) {
        console.error('Unable to clear legacy Aide Memoire drafts.', error)
      }
    }

    void removeLegacyDrafts()
  }, [])

  useEffect(() => {
    let ticking = false

    function handleScroll() {
      if (ticking) return

      ticking = true
      requestAnimationFrame(() => {
        const nextScrolled = window.scrollY > 44
        setIsRegistryScrolled((current) =>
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

  async function loadProjects() {
    await refreshProjects()
  }

  function clearFilters() {
    setSearchTerm('')
    setProvinceFilter('')
    setMunicipalityFilter('')
    setProgramFilters([])
    setFundingYearFilters([])
    setStatusFilter('')
    setRiskFilter('')
  }

  const allowedProjects = useMemo(() => {
    return filterProjectsByAor(projects, auth)
  }, [projects, auth])

  const provinces = useMemo(() => {
    return Array.from(
      new Set(
        allowedProjects
          .map((project) =>
            getCanonicalProjectProvinceOrHuc(project.province, project.municipality),
          )
          .filter(Boolean),
      ),
    ).sort()
  }, [allowedProjects])

  const municipalities = useMemo(() => {
    return Array.from(
      new Set(
        allowedProjects
          .filter((project) =>
            provinceFilter
              ? getCanonicalProjectProvinceOrHuc(
                  project.province,
                  project.municipality,
                ) === provinceFilter
              : true,
          )
          .map((project) =>
            getCanonicalProjectLgu(project.province, project.municipality),
          )
          .filter(Boolean),
      ),
    ).sort()
  }, [allowedProjects, provinceFilter])

  const programs = useMemo(() => {
    return Array.from(
      new Set(
        allowedProjects
          .map((project) => getProjectFundingProgram(project))
          .filter(Boolean),
      ),
    ).sort()
  }, [allowedProjects])

  const fundingYears = useMemo(() => {
    return Array.from(
      new Set(allowedProjects.map((project) => textValue(project.funding_year)).filter(Boolean)),
    ).sort((a, b) => Number(b) - Number(a))
  }, [allowedProjects])

  const statuses = useMemo(() => {
    return Array.from(
      new Set(allowedProjects.map((project) => getRegistryStatus(project)).filter(Boolean)),
    ).sort()
  }, [allowedProjects])

  const risks = useMemo(() => {
    return Array.from(
      new Set(allowedProjects.map((project) => getRegistryRisk(project)).filter(Boolean)),
    ).sort()
  }, [allowedProjects])

  const filteredProjects = useMemo(() => {
    return allowedProjects.filter((project) => {
      const searchableText = [
        project.project_name,
        project.subaybayan_project_code,
        project.description,
        project.barangay,
        project.municipality,
        project.province,
        project.funding_year,
        project.funding_source,
        getProjectFundingProgram(project),
        project.project_type,
        project.implementing_office,
        project.contractor,
        getRegistryStatus(project),
        getRegistryRisk(project),
      ]
        .map(textValue)
        .join(' ')
        .toLowerCase()

      const searchMatches = searchTerm.trim()
        ? searchableText.includes(searchTerm.trim().toLowerCase())
        : true

      const provinceMatches = provinceFilter
        ? getCanonicalProjectProvinceOrHuc(
            project.province,
            project.municipality,
          ) === provinceFilter
        : true

      const municipalityMatches = municipalityFilter
        ? getCanonicalProjectLgu(project.province, project.municipality) ===
          municipalityFilter
        : true

      const programMatches = matchesMultiFilter(
        getProjectFundingProgram(project),
        programFilters,
      )

      const fundingYearMatches = matchesMultiFilter(
        textValue(project.funding_year),
        fundingYearFilters,
      )

      const statusMatches = statusFilter
        ? getRegistryStatus(project) === statusFilter
        : true

      const riskMatches = riskFilter
        ? getRegistryRisk(project) === riskFilter
        : true

      return (
        searchMatches &&
        provinceMatches &&
        municipalityMatches &&
        programMatches &&
        fundingYearMatches &&
        statusMatches &&
        riskMatches
      )
    })
  }, [
    allowedProjects,
    searchTerm,
    provinceFilter,
    municipalityFilter,
    programFilters,
    fundingYearFilters,
    statusFilter,
    riskFilter,
  ])

  const totalCost = useMemo(() => {
    return filteredProjects
      .filter((project) => !isPlaceholderProjectTitle(project))
      .reduce((sum, project) => sum + getOfficialProjectCost(project), 0)
  }, [filteredProjects])

  const underProcurementCount = filteredProjects.filter(
    (project) => getRegistryStatus(project) === 'Under Procurement',
  ).length

  const notStartedCount = filteredProjects.filter(
    (project) => getRegistryStatus(project) === 'Not Yet Started',
  ).length

  const ongoingCount = filteredProjects.filter(
    (project) => getRegistryStatus(project) === 'Ongoing',
  ).length

  const completedCount = filteredProjects.filter(
    (project) => getRegistryStatus(project) === 'Completed',
  ).length

  const highRiskCount = filteredProjects.filter((project) =>
    getRegistryRisk(project) === 'High',
  ).length

  const activeFilterCount = [
    searchTerm,
    provinceFilter,
    municipalityFilter,
    programFilters.length ? 'programs' : '',
    fundingYearFilters.length ? 'years' : '',
    statusFilter,
    riskFilter,
  ].filter(Boolean).length

  const canCreateProject = isAdmin || isROEngineer

  const registryActionItems: ActionMenuItem[] = [
    {
      id: 'refresh-projects',
      label: 'Refresh Projects',
      icon: <RefreshIcon />,
      onSelect: loadProjects,
      tone: 'primary',
    },
    ...(isAdmin
      ? [
          {
            id: 'import-projects',
            label: 'Import Projects',
            icon: <ImportIcon />,
            onSelect: () => navigate('/projects/import-subaybayan'),
            tone: 'document' as const,
          },
        ]
      : []),
    ...(canCreateProject
      ? [
          {
            id: 'add-project',
            label: 'Add Project',
            icon: <AddIcon />,
            onSelect: () => navigate('/projects/create'),
            tone: 'accent' as const,
          },
        ]
      : []),
  ]


  function desktopFilterClass(selected: boolean) {
    return isDesktopViewport ? `registry-filter-control${selected ? ' is-filtered' : ''}` : ''
  }

  const filterControls = [
    <SingleSelectFilter
      key="province"
      className={desktopFilterClass(Boolean(provinceFilter))}
      label="Province/HUC"
      value={provinceFilter}
      options={[
        { value: '', label: 'All Provinces/HUCs' },
        ...provinces.map((province) => ({
          value: province,
          label: province,
        })),
      ]}
      onChange={(value) => {
        setProvinceFilter(value)
        setMunicipalityFilter('')
      }}
    />,
    <SingleSelectFilter
      key="municipality"
      className={desktopFilterClass(Boolean(municipalityFilter))}
      label="LGU / Municipality"
      value={municipalityFilter}
      options={[
        { value: '', label: 'All LGUs' },
        ...municipalities.map((municipality) => ({
          value: municipality,
          label: municipality,
        })),
      ]}
      onChange={setMunicipalityFilter}
    />,
    <MultiSelectFilter
      key="program"
      className={desktopFilterClass(programFilters.length > 0)}
      label="Program"
      options={programs}
      values={programFilters}
      onChange={setProgramFilters}
      allLabel="All Programs"
    />,
    <MultiSelectFilter
      key="funding-year"
      className={desktopFilterClass(fundingYearFilters.length > 0)}
      label="Funding Year"
      options={fundingYears}
      values={fundingYearFilters}
      onChange={setFundingYearFilters}
      allLabel="All Funding Years"
      formatOptionLabel={(year) => formatFundingYear(year)}
    />,
    <SingleSelectFilter
      key="status"
      className={desktopFilterClass(Boolean(statusFilter))}
      label="Status"
      value={statusFilter}
      options={[
        { value: '', label: 'All Status' },
        ...statuses.map((status) => ({
          value: status,
          label: status,
        })),
      ]}
      onChange={setStatusFilter}
    />,
    <SingleSelectFilter
      key="risk"
      className={desktopFilterClass(Boolean(riskFilter))}
      label="Risk"
      value={riskFilter}
      options={[
        { value: '', label: 'All Risk Levels' },
        ...risks.map((risk) => ({
          value: risk,
          label: risk,
        })),
      ]}
      onChange={setRiskFilter}
    />,
  ]

  const filterFields = isDesktopViewport ? (
    <div className="registry-filter-groups">
      <fieldset className="registry-filter-group">
        <legend>Location</legend>
        {filterControls.slice(0, 2)}
      </fieldset>
      <fieldset className="registry-filter-group">
        <legend>Funding</legend>
        {filterControls.slice(2, 4)}
      </fieldset>
      <fieldset className="registry-filter-group">
        <legend>Monitoring</legend>
        {filterControls.slice(4, 6)}
      </fieldset>
    </div>
  ) : (
    <>
      {filterControls}
      {activeFilterCount > 0 && (
        <button type="button" className="projects-clear-btn pm-unified-clear" onClick={clearFilters}>
          Clear Filters
        </button>
      )}
    </>
  )

  const desktopRows = useMemo<DesktopRegistryRow[]>(() => {
    if (!isDesktopViewport) return []
    return filteredProjects.map(project => {
      const status = getRegistryStatus(project)
      const risk = getRegistryRisk(project)
      const variance = getTargetPhysicalInfo(project)
      const latest = textValue(project.subaybayan_project_code) ? getLatestSubayMonthlyUpdate(project) : null
      const latestRiskText = latest?.risk.trim().toLowerCase()
      const riskLabel = status !== 'Completed' && risk === 'None' && latest
        ? latestRiskText === 'ahead' ? 'Ahead' : latestRiskText === 'on schedule' ? 'On schedule' : latestRiskText === 'no risk' ? 'No risk' : !latestRiskText ? 'Risk not recorded' : null
        : null
      const riskDetail = risk === 'High'
        ? latest?.remarks || getPmsHighRiskCauses(project).map(cause => cause.label === 'Other / Unspecified' ? 'Reason not recorded' : cause.label).join(' · ')
        : null
      return {
        id: project.id,
        title: textValue(project.project_name) || 'Untitled Project',
        code: textValue(project.subaybayan_project_code),
        funding: formatFundingDisplay(project),
        fundingYear: project.funding_year,
        location: [project.barangay, project.municipality, project.province].map(textValue).filter(Boolean).join(', ') || 'No location encoded',
        status,
        statusTone: getStatusClass(status),
        risk,
        riskTone: getRiskClass(risk),
        riskLabel,
        riskDetail,
        physical: getRegistryPhysical(project.physical_accomplishment),
        variance: getRegistryPhysical(project.target_physical_accomplishment) === null ? null : variance.compactLabel,
        varianceTone: variance.className,
        updatedAt: project.updated_at,
        canUpdate: canUpdateProjectByAor(project, auth),
      }
    })
  }, [filteredProjects, auth, isDesktopViewport])

  if (isDesktopViewport) {
    const chips = [
      ...(provinceFilter ? [{ key: 'province', label: provinceFilter, onRemove: () => { setProvinceFilter(''); setMunicipalityFilter('') } }] : []),
      ...(municipalityFilter ? [{ key: 'municipality', label: municipalityFilter, onRemove: () => setMunicipalityFilter('') }] : []),
      ...programFilters.map(program => ({ key: `program:${program}`, label: program, onRemove: () => setProgramFilters(values => values.filter(value => value !== program)) })),
      ...fundingYearFilters.map(year => ({ key: `year:${year}`, label: formatFundingYear(year), onRemove: () => setFundingYearFilters(values => values.filter(value => value !== year)) })),
      ...(statusFilter ? [{ key: 'status', label: statusFilter, onRemove: () => setStatusFilter('') }] : []),
      ...(riskFilter ? [{ key: 'risk', label: `Risk: ${riskFilter}`, onRemove: () => setRiskFilter('') }] : []),
    ]
    return (
      <DesktopProjectRegistry
        rows={desktopRows}
        total={allowedProjects.length}
        search={searchTerm}
        onSearch={setSearchTerm}
        filtersOpen={filtersOpen}
        onToggleFilters={() => setFiltersOpen(open => !open)}
        onClearFilters={clearFilters}
        filterChips={chips}
        filterSignature={JSON.stringify([searchTerm, provinceFilter, municipalityFilter, programFilters, fundingYearFilters, statusFilter, riskFilter])}
        filterFields={filterFields}
        loading={loading}
        refreshing={refreshing}
        errorMessage={errorMessage}
        onRefresh={loadProjects}
        onImport={isAdmin ? () => navigate('/projects/import-subaybayan') : undefined}
        onAdd={canCreateProject ? () => navigate('/projects/create') : undefined}
        onView={id => navigate(`/projects/${id}`)}
        onUpdate={id => {
          const project = filteredProjects.find(record => record.id === id)
          if (project && canUpdateProjectByAor(project, auth)) navigate(`/projects/${id}/updates`, { state: { project } })
        }}
      />
    )
  }


  return (
    <div
      className={`projects-page ${
        isRegistryScrolled ? 'is-registry-scrolled' : ''
      } ${filtersOpen ? 'filters-open' : ''}`}
    >
      {!isDesktopViewport && (
        <>
          <section className="projects-hero projects-registry-hero">
            <div className="projects-hero-copy">
              <p className="projects-eyebrow">Project Workspace</p>
              <h1>Project Registry</h1>
              <p>
                Mobile-first project monitoring cards for field inspection, validation,
                and progress tracking.
              </p>
            </div>
          </section>
          <div className="projects-hero-spacer" aria-hidden="true" />
        </>
      )}

      <ActionMenu
        items={registryActionItems}
        ariaLabel="Project Registry actions"
        launcherLabel="Open Project Registry actions"
        className="projects-action-menu"
      />

      {errorMessage && projects.length === 0 && (
        <section className="projects-error-card" role="alert">
          <h2>Projects unavailable</h2>
          <p>{errorMessage}</p>
          <button type="button" onClick={loadProjects}>Retry</button>
        </section>
      )}

      {refreshing && projects.length > 0 && (
        <p className="projects-background-refresh" role="status">Updating projects…</p>
      )}


      <section className="projects-summary-grid" aria-label="Project summary">
        <div className="projects-summary-card">
          <span>Total Projects</span>
          <strong>{filteredProjects.length}</strong>
        </div>

        <div className="projects-summary-card orange">
          <span>Under Procurement</span>
          <strong>{underProcurementCount}</strong>
        </div>

        <div className="projects-summary-card gray">
          <span>Not Yet Started</span>
          <strong>{notStartedCount}</strong>
        </div>

        <div className="projects-summary-card orange">
          <span>Ongoing</span>
          <strong>{ongoingCount}</strong>
        </div>

        <div className="projects-summary-card green">
          <span>Completed</span>
          <strong>{completedCount}</strong>
        </div>

        <div className="projects-summary-card red">
          <span>High Risk</span>
          <strong>{highRiskCount}</strong>
        </div>

        <div className="projects-summary-card projects-cost-card" title={formatCurrency(totalCost)}>
          <span>Filtered Project Cost</span>
          <strong>{formatCompactCurrency(totalCost)}</strong>
        </div>
      </section>

      <section
        className={`projects-filter-card pm-unified-filter-panel ${
          filtersOpen ? 'is-open' : ''
        } ${activeFilterCount > 0 ? 'has-active-filters' : ''}`}
        aria-label="Project Registry filters"
      >
        <div className="pm-unified-filter-bar">
          <div className="pm-unified-filter-summary">
            <span className="pm-unified-filter-icon" aria-hidden="true">
              <FilterIcon />
            </span>

            <div className="pm-unified-filter-text">
              <p>Project filters</p>
              <strong>
                {[
                  searchTerm.trim() ? `Search: ${searchTerm.trim()}` : '',
                  programFilters.length
                    ? `Programs: ${programFilters.join(', ')}`
                    : '',
                  fundingYearFilters.length
                    ? `FY: ${fundingYearFilters.join(', ')}`
                    : '',
                  provinceFilter,
                  municipalityFilter,
                  statusFilter,
                  riskFilter,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'All projects'}
              </strong>
            </div>
          </div>

          <div className="pm-unified-filter-actions">
            <span>
              {filteredProjects.length} / {allowedProjects.length}
            </span>

            <button
              type="button"
              className="pm-unified-filter-toggle"
              onClick={() => setFiltersOpen((open) => !open)}
              aria-expanded={filtersOpen}
            >
              {filtersOpen ? 'Hide' : 'Filter'}
            </button>
          </div>
        </div>

        <div className="pm-unified-filter-body" hidden={!filtersOpen}>
          <label className="pm-unified-search-field">
            <SearchIcon />
            <input
              type="search"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder="Search project, LGU, program, status..."
              aria-label="Search projects"
            />
          </label>

          <div className="projects-filter-grid pm-unified-filter-grid">
            {filterFields}
          </div>
        </div>
      </section>

      <section className="projects-list-card projects-compact-list-card">
        <div className="projects-list-header">
          <div>
            <p className="projects-section-eyebrow">Records</p>
            <h2>Project List</h2>
          </div>

          <span className="projects-count-pill">
            {filteredProjects.length} / {allowedProjects.length}
          </span>
        </div>

        {filteredProjects.length === 0 ? (
          <div className="projects-empty">
            <h3>{loading ? 'Preparing projects…' : 'No projects found'}</h3>
            <p>
              {loading
                ? 'Cached project records will appear here as soon as they are available.'
                : 'Adjust the filters or clear all filters to show available projects.'}
            </p>
          </div>
        ) : (
          <div className="projects-compact-list">
            {filteredProjects.map((project) => {
              const physical = Math.min(
                100,
                Math.max(0, toNumber(project.physical_accomplishment)),
              )
              const financial = Math.min(
                100,
                Math.max(0, toNumber(project.financial_accomplishment)),
              )
              const computedRisk = getRegistryRisk(project)
              const displayStatus = getRegistryStatus(project)
              const varianceInfo = getTargetPhysicalInfo(project)
              const canUpdateProject = canUpdateProjectByAor(project, auth)
              const location = [project.barangay, project.municipality, project.province]
                .map(textValue)
                .filter(Boolean)
                .join(', ')
              return (
                <article key={project.id} className={getProjectCardClass(computedRisk)}>
                  <div className="project-row-main">
                    <p className="project-row-program">{formatFundingDisplay(project)}</p>

                    <h3>{textValue(project.project_name) || 'Untitled Project'}</h3>
                    <p className="project-row-location">
                      {location || 'No location encoded'}
                    </p>

                  </div>

                  <div className="project-row-status-stack">
                    <span className={`project-status ${getStatusClass(displayStatus)}`}>
                      {displayStatus}
                    </span>
                    {getRiskClass(computedRisk) !== 'none' && (
                      <span className={`project-risk ${getRiskClass(computedRisk)}`}>
                        {computedRisk}
                      </span>
                    )}
                    <span className={`project-row-variance ${varianceInfo.className}`}>
                      {varianceInfo.compactLabel}
                    </span>
                  </div>

                  <div className="project-row-metrics">
                    <div className="project-row-metric">
                      <span>Physical</span>
                      <strong>{formatPercent(physical)}</strong>
                    </div>

                    <div className="project-row-metric">
                      <span>Financial</span>
                      <strong>{formatPercent(financial)}</strong>
                    </div>

                  </div>

                  <div className="project-row-actions">
                    <button
                      type="button"
                      className="project-row-action view"
                      onClick={() => navigate(`/projects/${project.id}`)}
                      aria-label={`View ${textValue(project.project_name) || 'project'}`}
                    >
                      <ViewIcon />
                      <span>View</span>
                    </button>

                    {canUpdateProject && (
                      <button
                        type="button"
                        className="project-row-action update"
                        onClick={() =>
                          navigate(`/projects/${project.id}/updates`, { state: { project } })
                        }
                        aria-label={`Update ${textValue(project.project_name) || 'project'}`}
                      >
                        <UpdateIcon />
                        <span>Update</span>
                      </button>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
