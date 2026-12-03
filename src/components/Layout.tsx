import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { reportingScope, canUseActualDashboard, permittedDashboardSource } from '../utils/reportingAor'
import { useDesktopViewport } from '../hooks/useDesktopViewport'
import AdvisoryTicker from './AdvisoryTicker'
import LogoutConfirmationDialog from './LogoutConfirmationDialog'
import NetworkBackdrop from './NetworkBackdrop'
import { preloadRoute, scheduleRoutePreloads } from '../lib/routePreload'
import { initializeSharedProjects, refreshSharedProjects } from '../lib/projectDataCache'
import {
  getPathnameFromRoute,
  getRememberedSectionRoute,
  getRouteFromLocation,
  getRouteScroll,
  rememberProtectedRoute,
  saveRouteScroll,
  type PmsNavigationSection,
} from '../lib/navigationMemory'
import pms10Wordmark from '../assets/pms10-geospatial-wordmark.svg'
import '../styles/layout.css'
import '../styles/sidebarFooterDesktopPolish.css'
import '../styles/sidebarBrandingPolish.css'
import '../styles/sidebarInstitutionalRefresh.css'
import '../styles/dashboardDataSourceSwitch.css'
import '../styles/filterMotion.css'

const InspectionFollowUps = lazy(() => import('./InspectionFollowUps'))

type LayoutProps = {
  children?: ReactNode
}

type AppIconProps = {
  type: 'home' | 'projects' | 'create' | 'map' | 'comparison' | 'reports' | 'sync' | 'advisories' | 'users'
}

type NavItem = {
  key: string
  label: string
  mobileLabel: string
  to: string
  icon: AppIconProps['type']
  adminOnly?: boolean
  adminOrEngineerOnly?: boolean
  desktopOnly?: boolean
}

const NAV_ITEMS: NavItem[] = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    mobileLabel: 'Home',
    to: '/dashboard',
    icon: 'home',
  },
  {
    key: 'projects',
    label: 'Projects',
    mobileLabel: 'Projects',
    to: '/projects',
    icon: 'projects',
  },
  {
    key: 'map',
    label: 'GIS Map',
    mobileLabel: 'Map',
    to: '/map',
    icon: 'map',
  },
  {
    key: 'comparison',
    label: 'RPMES Comparison',
    mobileLabel: 'RPMES',
    to: '/rpmes-comparison',
    icon: 'comparison',
    desktopOnly: true,
  },
  {
    key: 'reports',
    label: 'Reports',
    mobileLabel: 'Reports',
    to: '/reports',
    icon: 'reports',
  },
  {
    key: 'sync',
    label: 'Offline Sync',
    mobileLabel: 'Sync',
    to: '/offline-sync',
    icon: 'sync',
    adminOrEngineerOnly: true,
  },
  {
    key: 'advisories',
    label: 'Advisories',
    mobileLabel: 'Advisory',
    to: '/advisories',
    icon: 'advisories',
    adminOnly: true,
  },
  {
    key: 'users',
    label: 'User Management',
    mobileLabel: 'Users',
    to: '/users',
    icon: 'users',
    adminOnly: true,
  },
]

// Presentation groups only. NAV_ITEMS remains the single source of routes and permissions.
const DESKTOP_NAV_GROUPS: { label: string; itemKeys: string[] }[] = [
  { label: 'Overview', itemKeys: ['dashboard', 'projects', 'map'] },
  { label: 'Monitoring & Reporting', itemKeys: ['comparison', 'reports', 'sync'] },
  { label: 'Administration', itemKeys: ['advisories', 'users'] },
]

function getInitials(name: string) {
  const cleanName = name.replace(/[^a-zA-Z\s.]/g, ' ').replace(/\s+/g, ' ').trim()
  const lowerName = cleanName.toLowerCase()

  if (
    lowerName.includes('jay') &&
    lowerName.includes('vanny') &&
    lowerName.includes('orabao')
  ) {
    return 'JVSO'
  }

  const words = cleanName
    .split(' ')
    .map((word) => word.replace('.', '').trim())
    .filter(Boolean)

  return (
    words
      .slice(0, 4)
      .map((word) => word.charAt(0))
      .join('')
      .toUpperCase() || 'DU'
  )
}

function isProjectDetailsPath(pathname: string) {
  return /^\/projects\/[^/]+$/.test(pathname) && pathname !== '/projects/create'
}

function isProjectUpdatePath(pathname: string) {
  return /^\/projects\/[^/]+\/updates/.test(pathname)
}

function isProjectEditPath(pathname: string) {
  return /^\/projects\/[^/]+\/edit/.test(pathname)
}

function AppIcon({ type }: AppIconProps) {
  if (type === 'home') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 11.5 12 5l8 6.5v7.2a1.3 1.3 0 0 1-1.3 1.3h-4.1v-5.4H9.4V20H5.3A1.3 1.3 0 0 1 4 18.7v-7.2Z" />
      </svg>
    )
  }

  if (type === 'projects') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h4A1.5 1.5 0 0 1 11 5.5v4A1.5 1.5 0 0 1 9.5 11h-4A1.5 1.5 0 0 1 4 9.5v-4Zm9 0A1.5 1.5 0 0 1 14.5 4h4A1.5 1.5 0 0 1 20 5.5v4a1.5 1.5 0 0 1-1.5 1.5h-4A1.5 1.5 0 0 1 13 9.5v-4Zm-9 9A1.5 1.5 0 0 1 5.5 13h4a1.5 1.5 0 0 1 1.5 1.5v4A1.5 1.5 0 0 1 9.5 20h-4A1.5 1.5 0 0 1 4 18.5v-4Zm9 0a1.5 1.5 0 0 1 1.5-1.5h4a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5h-4a1.5 1.5 0 0 1-1.5-1.5v-4Z" />
      </svg>
    )
  }

  if (type === 'create') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M11 5a1 1 0 0 1 2 0v6h6a1 1 0 1 1 0 2h-6v6a1 1 0 1 1-2 0v-6H5a1 1 0 1 1 0-2h6V5Z" />
      </svg>
    )
  }

  if (type === 'map') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 3a7 7 0 0 0-7 7c0 5.25 7 11 7 11s7-5.75 7-11a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 12 7a2.5 2.5 0 0 1 0 5.5Z" />
      </svg>
    )
  }

  if (type === 'comparison') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm0 6v8h5v-8H4Zm7 0v8h9v-8h-9ZM4 6v2h16V6H4Z" />
      </svg>
    )
  }

  if (type === 'reports') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6 3.5h9.2L19 7.3v13.2H6V3.5Zm8.4 1.8v3h3l-3-3ZM8 11h8v1.6H8V11Zm0 3.4h8V16H8v-1.6Zm0 3.4h5.5v1.6H8v-1.6Z" />
      </svg>
    )
  }

  if (type === 'advisories') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 10.2v3.6c0 .7.6 1.2 1.2 1.2H7l1.1 4h2.2l-1.1-4h1.2l7.7 3V6l-7.7 3H5.2C4.6 9 4 9.6 4 10.2Zm15-5.7h1.5v15H19v-15Z" />
      </svg>
    )
  }

  if (type === 'sync') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M17.7 7.2A7.8 7.8 0 0 0 4.5 11h2.2a5.7 5.7 0 0 1 9.5-2.3L13.7 11H20V4.7l-2.3 2.5ZM6.3 16.8A7.8 7.8 0 0 0 19.5 13h-2.2a5.7 5.7 0 0 1-9.5 2.3l2.5-2.3H4v6.3l2.3-2.5Z" />
      </svg>
    )
  }

  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4Zm-7 8a7 7 0 0 1 14 0H5Z" />
    </svg>
  )
}


function normalizeRoleValue(role: unknown) {
  return String(role ?? '').trim().toLowerCase()
}

function isRole(role: unknown, allowed: string[]) {
  const current = normalizeRoleValue(role)
  return allowed.some((item) => current === normalizeRoleValue(item))
}

function getCompactRoleLabel(role: unknown, fallback: string) {
  const current = normalizeRoleValue(role || fallback)

  if (current === 'admin') return 'Admin'
  if (current === 'ro engineer' || current === 'ro engineers') return 'RO'
  if (current === 'po engineer' || current === 'po engineers' || current === 'engineer') return 'PO'
  if (current === 'regional director' || current === 'rd') return 'RD'
  if (current === 'assistant regional director' || current === 'ard') return 'ARD'
  if (current === 'pdmu chief' || current === 'pdmu chief/head' || current === 'pdmu head') {
    return 'Chief'
  }
  if (current === 'provincial director' || current === 'pd') return 'PD'
  if (current === 'city director' || current === 'cd') return 'CD'
  if (current === 'clgoo') return 'CLGOO'
  if (current === 'mlgoo') return 'MLGOO'
  if (current === 'project evaluation officer' || current === 'peo') return 'PEO'
  if (current === 'viewer') return 'Viewer'

  return fallback || 'User'
}


type DesktopPageMeta = {
  eyebrow: string
  title: string
}

function getDesktopPageMeta(pathname: string): DesktopPageMeta {
  if (pathname === '/' || pathname === '/dashboard') {
    return { eyebrow: 'DILG Region X', title: 'PDMU Project Monitoring Dashboard' }
  }

  if (pathname === '/projects') {
    return { eyebrow: 'Project Workspace', title: 'Project Registry' }
  }

  if (pathname === '/projects/create') {
    return { eyebrow: 'Project Workspace', title: 'Enroll Project' }
  }

  if (pathname === '/projects/import-subaybayan') {
    return { eyebrow: 'Project Workspace', title: 'Import Projects' }
  }

  if (isProjectUpdatePath(pathname)) {
    return { eyebrow: 'Field Monitoring', title: 'Project Update' }
  }

  if (isProjectEditPath(pathname)) {
    return { eyebrow: 'Project Workspace', title: 'Edit Project' }
  }

  if (isProjectDetailsPath(pathname)) {
    return { eyebrow: 'Project Workspace', title: 'Project Details' }
  }

  if (pathname === '/map') {
    return { eyebrow: 'GIS Mapping', title: 'Project GIS Map' }
  }

  if (pathname === '/rpmes-comparison') {
    return { eyebrow: 'Project Monitoring', title: 'RPMES Comparison' }
  }

  if (pathname.startsWith('/reports')) {
    return { eyebrow: 'Reporting', title: 'Project Monitoring Reports' }
  }

  if (pathname.startsWith('/offline-sync')) {
    return { eyebrow: 'Field Data', title: 'Offline Sync' }
  }

  if (pathname.startsWith('/advisories')) {
    return { eyebrow: 'System Communications', title: 'PMS10 Advisories' }
  }

  if (pathname.startsWith('/users')) {
    return { eyebrow: 'Administration', title: 'User Management' }
  }

  return { eyebrow: 'PMS10', title: 'Project Monitoring System' }
}

function isNavItemPath(item: NavItem, pathname: string) {
  if (item.key === 'dashboard') return pathname === '/' || pathname === '/dashboard'
  if (item.key === 'projects') return pathname === '/projects' || pathname.startsWith('/projects/')
  if (item.key === 'map') return pathname === '/map' || pathname.startsWith('/map/')
  if (item.key === 'reports') return pathname === '/reports' || pathname.startsWith('/reports/')
  if (item.key === 'sync') return pathname === '/offline-sync' || pathname.startsWith('/offline-sync/')
  if (item.key === 'advisories') return pathname === '/advisories' || pathname.startsWith('/advisories/')
  if (item.key === 'users') return pathname === '/users' || pathname.startsWith('/users/')
  return pathname === item.to
}

function getNavSection(item: NavItem): PmsNavigationSection {
  if (item.key === 'projects') return 'projects'
  if (item.key === 'map') return 'map'
  if (item.key === 'reports') return 'reports'
  if (item.key === 'sync') return 'sync'
  if (item.key === 'advisories') return 'advisories'
  if (item.key === 'users') return 'users'
  return 'dashboard'
}

type DashboardViewMode = 'executive' | 'detailed'
type DashboardDataSource = 'official' | 'onsite'

const DASHBOARD_VIEW_STORAGE_KEY = 'pms10:dashboard-view'
const DASHBOARD_VIEW_STATE_EVENT = 'pms10:dashboard-view-state'
const DASHBOARD_VIEW_REQUEST_EVENT = 'pms10:dashboard-view-request'
const DASHBOARD_DATA_SOURCE_STORAGE_KEY = 'pms10:dashboard-data-source'
const DASHBOARD_DATA_SOURCE_STATE_EVENT = 'pms10:dashboard-data-source-state'
const DASHBOARD_DATA_SOURCE_REQUEST_EVENT = 'pms10:dashboard-data-source-request'

function canUseExecutiveDashboardFromLayout(auth: any, profileRole: unknown) {
  if (
    Boolean(auth?.isAdmin) ||
    Boolean(auth?.isViewer) ||
    Boolean(auth?.isROEngineer) ||
    Boolean(auth?.isPOEngineer) ||
    Boolean(auth?.isEngineer)
  ) {
    return true
  }

  return new Set([
    'admin',
    'viewer',
    'rd',
    'regional director',
    'ard',
    'assistant regional director',
    'pd',
    'provincial director',
    'cd',
    'city director',
    'mlgoo',
    'clgoo',
    'peo',
    'project evaluation officer',
    'ch',
    'chief',
    'pdmu chief',
    'pdmu chief/head',
    'pdmu head',
    'ro engineer',
    'ro engineers',
    'po engineer',
    'po engineers',
    'engineer',
  ]).has(normalizeRoleValue(profileRole))
}

export default function Layout({ children }: LayoutProps) {
  const auth = useAuth() as any
  const navigate = useNavigate()
  const location = useLocation()
  const headerRef = useRef<HTMLElement | null>(null)
  const desktopNavRef = useRef<HTMLElement | null>(null)
  const desktopHighlightRef = useRef<HTMLSpanElement | null>(null)
  const logoutDialogRef = useRef<HTMLDialogElement>(null)
  const lastMobilePointerNavRef = useRef<{ path: string; at: number } | null>(null)
  const mobileViewportBaselineRef = useRef(0)

  const user = auth?.user
  const profile = auth?.profile

  const profileRole = profile?.role || user?.user_metadata?.role || ''

  const isAdmin = Boolean(auth?.isAdmin) || isRole(profileRole, ['Admin'])
  const isEngineer =
    Boolean(auth?.isEngineer) ||
    Boolean(auth?.isPOEngineer) ||
    Boolean(auth?.isROEngineer) ||
    isRole(profileRole, ['Engineer', 'PO Engineer', 'PO Engineers', 'RO Engineer', 'RO Engineers'])

  const signOutFn = auth?.signOut || auth?.logout

  const [isScrolled, setIsScrolled] = useState(false)
  const [headerHeight, setHeaderHeight] = useState(74)
  const [pendingMobilePath, setPendingMobilePath] = useState('')
  const [headerPortalReady, setHeaderPortalReady] = useState(false)
  const [mobileKeyboardOpen, setMobileKeyboardOpen] = useState(false)
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(() => {
    if (typeof window === 'undefined') return false
    return window.localStorage.getItem('pms10:desktop-sidebar-collapsed') === '1'
  })

  const isDesktopViewport = useDesktopViewport()
  const hasExecutiveDashboard = canUseExecutiveDashboardFromLayout(auth, profileRole)
  const allowsActual = canUseActualDashboard(auth)
  const [globalDashboardView, setGlobalDashboardView] = useState<DashboardViewMode>(() => {
    if (typeof window === 'undefined') return 'executive'

    return window.localStorage.getItem(DASHBOARD_VIEW_STORAGE_KEY) === 'detailed'
      ? 'detailed'
      : 'executive'
  })
  const [requestedDashboardDataSource, setGlobalDashboardDataSource] = useState<DashboardDataSource>(() =>
    typeof window !== 'undefined' &&
    window.localStorage.getItem(DASHBOARD_DATA_SOURCE_STORAGE_KEY) === 'onsite'
      ? 'onsite'
      : 'official',
  )

  const globalDashboardDataSource = permittedDashboardSource(auth, requestedDashboardDataSource)

  const currentRoute = useMemo(
    () => getRouteFromLocation(location),
    [location.pathname, location.search, location.hash],
  )

  useEffect(() => {
    setHeaderPortalReady(true)
  }, [])

  useEffect(() => {
    window.localStorage.setItem(
      'pms10:desktop-sidebar-collapsed',
      desktopSidebarCollapsed ? '1' : '0',
    )
  }, [desktopSidebarCollapsed])

  useEffect(() => {
    const handleDashboardViewState = (event: Event) => {
      const nextView = (event as CustomEvent<{ view?: DashboardViewMode }>).detail?.view

      if (nextView !== 'executive' && nextView !== 'detailed') return

      setGlobalDashboardView(nextView)
      window.localStorage.setItem(DASHBOARD_VIEW_STORAGE_KEY, nextView)
    }

    window.addEventListener(
      DASHBOARD_VIEW_STATE_EVENT,
      handleDashboardViewState as EventListener,
    )

    return () => {
      window.removeEventListener(
        DASHBOARD_VIEW_STATE_EVENT,
        handleDashboardViewState as EventListener,
      )
    }
  }, [])

  useEffect(() => {
    const onDashboardDataSourceState = (event: Event) => {
      const source = (event as CustomEvent<{ source?: DashboardDataSource }>).detail?.source
      if (source !== 'official' && source !== 'onsite') return

      const permitted = source === 'onsite' && allowsActual ? 'onsite' : 'official'
      setGlobalDashboardDataSource(permitted)
      window.localStorage.setItem(DASHBOARD_DATA_SOURCE_STORAGE_KEY, permitted)
    }

    window.addEventListener(DASHBOARD_DATA_SOURCE_STATE_EVENT, onDashboardDataSourceState as EventListener)
    return () => {
      window.removeEventListener(DASHBOARD_DATA_SOURCE_STATE_EVENT, onDashboardDataSourceState as EventListener)
    }
  }, [allowsActual])

  useEffect(() => {
    if (location.pathname !== '/dashboard') return

    const requestedView = new URLSearchParams(location.search).get('view')

    if (requestedView === 'executive' || requestedView === 'detailed') {
      setGlobalDashboardView(requestedView)
      window.localStorage.setItem(DASHBOARD_VIEW_STORAGE_KEY, requestedView)
    }
  }, [location.pathname, location.search])


  useEffect(() => {
    const visualViewport = window.visualViewport
    if (!visualViewport) return

    const isEditableElement = (element: Element | null) => {
      if (!(element instanceof HTMLElement)) return false
      if (element.isContentEditable) return true
      return element.matches('input, textarea, select, [role="textbox"]')
    }

    mobileViewportBaselineRef.current = Math.max(
      mobileViewportBaselineRef.current,
      visualViewport.height,
      window.innerHeight,
    )

    const updateKeyboardState = () => {
      const editing = isEditableElement(document.activeElement)

      if (!editing) {
        mobileViewportBaselineRef.current = Math.max(
          mobileViewportBaselineRef.current,
          visualViewport.height,
          window.innerHeight,
        )
        setMobileKeyboardOpen(false)
        return
      }

      const heightLoss = Math.max(
        0,
        mobileViewportBaselineRef.current - visualViewport.height,
      )

      setMobileKeyboardOpen(heightLoss >= 120)
    }

    const handleFocusOut = () => {
      window.setTimeout(updateKeyboardState, 100)
    }

    updateKeyboardState()
    visualViewport.addEventListener('resize', updateKeyboardState)
    window.addEventListener('focusin', updateKeyboardState)
    window.addEventListener('focusout', handleFocusOut)
    window.addEventListener('orientationchange', updateKeyboardState)

    return () => {
      visualViewport.removeEventListener('resize', updateKeyboardState)
      window.removeEventListener('focusin', updateKeyboardState)
      window.removeEventListener('focusout', handleFocusOut)
      window.removeEventListener('orientationchange', updateKeyboardState)
    }
  }, [])





  useEffect(() => {
    const previousScrollRestoration = window.history.scrollRestoration
    window.history.scrollRestoration = 'manual'

    return () => {
      window.history.scrollRestoration = previousScrollRestoration
    }
  }, [])

  useLayoutEffect(() => {
    const measureHeader = () => {
      const nextHeight = Math.ceil(headerRef.current?.getBoundingClientRect().height || 74)

      setHeaderHeight((current) => (current === nextHeight ? current : nextHeight))
    }

    measureHeader()

    const headerElement = headerRef.current
    let observer: ResizeObserver | null = null

    if (headerElement && 'ResizeObserver' in window) {
      observer = new ResizeObserver(measureHeader)
      observer.observe(headerElement)
    }

    window.addEventListener('resize', measureHeader)

    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measureHeader)
    }
  }, [headerPortalReady])

  useEffect(() => {
    setPendingMobilePath('')
    rememberProtectedRoute(currentRoute)

    const restoreY = getRouteScroll(currentRoute)
    let frameOne = 0
    let frameTwo = 0
    const timers: number[] = []
    let cancelled = false

    const restoreScroll = () => {
      if (cancelled) return

      window.scrollTo({
        top: restoreY,
        left: 0,
        behavior: 'auto',
      })
    }

    frameOne = window.requestAnimationFrame(() => {
      frameTwo = window.requestAnimationFrame(restoreScroll)
    })

    // Data-heavy routes grow after their first render. A couple of quiet retries
    // restore the user's exact working position once those cards/forms are mounted.
    timers.push(window.setTimeout(restoreScroll, 180))
    timers.push(window.setTimeout(restoreScroll, 650))

    return () => {
      cancelled = true
      window.cancelAnimationFrame(frameOne)
      window.cancelAnimationFrame(frameTwo)
      timers.forEach((timer) => window.clearTimeout(timer))
      saveRouteScroll(currentRoute, window.scrollY)
    }
  }, [currentRoute])

  useEffect(() => {
    const persistCurrentPlace = () => {
      rememberProtectedRoute(currentRoute)
      saveRouteScroll(currentRoute, window.scrollY)
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') persistCurrentPlace()
    }

    window.addEventListener('pagehide', persistCurrentPlace)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      window.removeEventListener('pagehide', persistCurrentPlace)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [currentRoute])

  useEffect(() => {
    let ticking = false

    const handleScroll = () => {
      if (ticking) return

      ticking = true

      window.requestAnimationFrame(() => {
        const scrollY = window.scrollY

        setIsScrolled((current) => {
          if (current) {
            return scrollY > 10
          }

          return scrollY > 36
        })

        ticking = false
      })
    }

    handleScroll()
    window.addEventListener('scroll', handleScroll, { passive: true })

    return () => {
      window.removeEventListener('scroll', handleScroll)
    }
  }, [])

  const visibleNavItems = useMemo(() => {
    return NAV_ITEMS.filter((item) => {
      if (item.desktopOnly && !isDesktopViewport) return false
      if (item.adminOnly) return isAdmin
      if (item.adminOrEngineerOnly) return isAdmin || isEngineer
      return true
    })
  }, [isAdmin, isEngineer, isDesktopViewport])
  const mobileNavItems = visibleNavItems.filter((item) => !item.desktopOnly)

  const desktopPageMeta = useMemo(
    () => {
      const meta = getDesktopPageMeta(location.pathname)
      if (location.pathname !== '/' && location.pathname !== '/dashboard') return meta
      const scope = reportingScope(auth)
      return { ...meta, eyebrow: scope.regional ? meta.eyebrow : scope.label }
    },
    [location.pathname, auth],
  )

  useEffect(() => {
    void initializeSharedProjects()
  }, [])

  useEffect(() => {
    function handleOnlineRefresh() {
      void refreshSharedProjects({ force: true })
    }

    window.addEventListener('online', handleOnlineRefresh)
    return () => window.removeEventListener('online', handleOnlineRefresh)
  }, [])

  useEffect(() => {
    // Reports is the heaviest navbar route. Warm its module shortly after the
    // authenticated shell paints instead of waiting for Android WebView's
    // requestIdleCallback, which can be delayed for several seconds.
    const reportsWarmTimer = window.setTimeout(() => {
      void preloadRoute('/reports')
    }, 120)

    const remainingLightweightPaths = visibleNavItems
      .filter((item) => item.key === 'projects')
      .map((item) => item.to)

    const cancelRemainingPreloads = scheduleRoutePreloads(
      remainingLightweightPaths,
    )

    return () => {
      window.clearTimeout(reportsWarmTimer)
      cancelRemainingPreloads()
    }
  }, [visibleNavItems])

  const displayName =
    profile?.full_name ||
    profile?.name ||
    profile?.display_name ||
    user?.user_metadata?.full_name ||
    user?.email ||
    'DILG User'

  const displayRole = getCompactRoleLabel(
    profileRole,
    isAdmin ? 'Admin' : isEngineer ? 'PO' : 'Viewer',
  )

  const initials = getInitials(String(displayName))

  const isItemActive = (item: NavItem) => {
    if (isNavItemPath(item, location.pathname)) return true

    if (pendingMobilePath) {
      const pendingPathname = getPathnameFromRoute(pendingMobilePath)
      if (pendingPathname && isNavItemPath(item, pendingPathname)) return true
    }

    return false
  }

  const getItemDestination = (item: NavItem) => {
    // The normal Dashboard workspace button always opens the operational
    // Detailed View. A direct website/dashboard opening still defaults to
    // Executive View.
    if (item.key === 'dashboard') return '/dashboard?view=detailed'
    if (item.key === 'comparison') return item.to

    // Every workspace button resumes the exact route last used in that section.
    // This applies even when the section is already active, so a nested working
    // page (Project Details / Edit / Update, etc.) is never reset to the root just
    // because the user clicked the sidebar item again.
    return getRememberedSectionRoute(getNavSection(item), item.to)
  }

  const navigateMobile = (item: NavItem) => {
    const destination = getItemDestination(item)
    const destinationPathname = getPathnameFromRoute(destination)
    const isSameDestination =
      destinationPathname === location.pathname &&
      destination === currentRoute

    if (isSameDestination) {
      window.scrollTo({
        top: 0,
        left: 0,
        behavior: 'smooth',
      })
      saveRouteScroll(currentRoute, 0)
      return
    }

    setPendingMobilePath(destination)
    navigate(destination)
  }

  const shellClassName = [
    'app-shell',
    isScrolled ? 'app-scrolled' : '',
    location.pathname === '/dashboard' ? 'app-dashboard-route' : '',
    location.pathname === '/projects' ? 'app-projects-route' : '',
    location.pathname === '/projects/create' ? 'app-project-create-route' : '',
    isProjectDetailsPath(location.pathname) ? 'app-project-details-route' : '',
    isProjectUpdatePath(location.pathname) ? 'app-project-updates-route' : '',
    isProjectEditPath(location.pathname) ? 'app-project-edit-route' : '',
    location.pathname === '/map' ? 'app-map-route' : '',
    location.pathname.startsWith('/reports') ? 'app-reports-route' : '',
    location.pathname.startsWith('/offline-sync') ? 'app-offline-sync-route' : '',
    location.pathname.startsWith('/advisories') ? 'app-advisories-route' : '',
    location.pathname.startsWith('/users') ? 'app-users-route' : '',
    desktopSidebarCollapsed ? 'app-sidebar-collapsed' : '',
  ]
    .filter(Boolean)
    .join(' ')

  const shellStyle = {
    '--app-header-live-h': `${headerHeight}px`,
    '--app-sidebar-w': desktopSidebarCollapsed ? '78px' : '264px',
  } as CSSProperties

  const handleLogout = () => {
    if (logoutDialogRef.current && !logoutDialogRef.current.open) logoutDialogRef.current.showModal()
  }

  const confirmLogout = async () => {
    if (typeof signOutFn !== 'function') throw new Error('Logout unavailable')
    await signOutFn()
    navigate('/login', { replace: true })
  }

  const handleGlobalDashboardView = (nextView: DashboardViewMode) => {
    setGlobalDashboardView(nextView)
    window.localStorage.setItem(DASHBOARD_VIEW_STORAGE_KEY, nextView)

    if (location.pathname === '/dashboard') {
      window.dispatchEvent(
        new CustomEvent(DASHBOARD_VIEW_REQUEST_EVENT, {
          detail: { view: nextView },
        }),
      )
      return
    }

    navigate(`/dashboard?view=${nextView}`)
  }

  const handleGlobalDashboardDataSource = (nextSource: DashboardDataSource) => {
    if (nextSource === 'onsite' && !allowsActual) return
    setGlobalDashboardDataSource(nextSource)
    window.localStorage.setItem(DASHBOARD_DATA_SOURCE_STORAGE_KEY, nextSource)

    if (location.pathname === '/dashboard') {
      window.dispatchEvent(new CustomEvent(DASHBOARD_DATA_SOURCE_REQUEST_EVENT, {
        detail: { source: nextSource },
      }))
    }
  }

  const activeMobileIndex = Math.max(
    0,
    mobileNavItems.findIndex((item) => isItemActive(item)),
  )

  const activeDesktopKey = visibleNavItems.find((item) => isItemActive(item))?.key

  // One persistent indicator follows the active route, including history navigation.
  // Measure in the scrollable nav's content coordinates so it stays aligned when
  // the sidebar is collapsed, resized, or scrolled.
  useLayoutEffect(() => {
    const nav = desktopNavRef.current
    const highlight = desktopHighlightRef.current
    if (!nav || !highlight) return

    if (!isDesktopViewport || !activeDesktopKey) {
      delete nav.dataset.highlightReady
      return
    }

    const activeLink = nav.querySelector<HTMLElement>(`[data-sidebar-key="${activeDesktopKey}"]`)
    if (!activeLink) {
      delete nav.dataset.highlightReady
      return
    }

    const alignHighlight = () => {
      const container = nav.getBoundingClientRect()
      const link = activeLink.getBoundingClientRect()
      if (!link.width || !link.height) {
        delete nav.dataset.highlightReady
        return
      }
      const x = link.left - container.left - nav.clientLeft + nav.scrollLeft
      const y = link.top - container.top - nav.clientTop + nav.scrollTop
      highlight.style.width = `${link.width}px`
      highlight.style.height = `${link.height}px`
      highlight.style.transform = `translate3d(${x}px, ${y}px, 0)`
      nav.dataset.highlightReady = 'true'
    }

    alignHighlight()
    const observer = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(alignHighlight)
      : null
    observer?.observe(nav)
    nav.querySelectorAll('.app-sidebar-nav-group, .app-sidebar-link').forEach((element) => {
      observer?.observe(element)
    })
    window.addEventListener('resize', alignHighlight)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', alignHighlight)
    }
  }, [activeDesktopKey, isDesktopViewport, desktopSidebarCollapsed, visibleNavItems])

  const appDesktopSidebar = (
    <aside
      className={[
        'app-desktop-sidebar',
        desktopSidebarCollapsed ? 'is-collapsed' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={shellStyle}
      aria-label="Desktop navigation"
    >
      {isDesktopViewport && <NetworkBackdrop variant="sidebar" />}
      <div className="app-sidebar-brand-row">
        <NavLink
          to="/dashboard"
          end
          className="app-sidebar-brand"
          aria-label="PMS10 dashboard"
          onPointerEnter={() => void preloadRoute('/dashboard')}
          onFocus={() => void preloadRoute('/dashboard')}
        >
          <span className="app-sidebar-logo-wrap" aria-hidden="true">
            <img src="/dilg-logo.png" alt="" className="app-sidebar-logo" />
          </span>
          <span className="app-sidebar-brand-copy">
            <img className="app-sidebar-wordmark" src={pms10Wordmark} alt="PMS10" />
            <span className="app-sidebar-brand-subtitle">Project Monitoring System</span>
          </span>
        </NavLink>
        <button
          type="button"
          className="app-sidebar-collapse-button app-sidebar-top-collapse"
          onClick={() => setDesktopSidebarCollapsed((current) => !current)}
          aria-expanded={!desktopSidebarCollapsed}
          aria-label={desktopSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={desktopSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M14.8 5.6 8.4 12l6.4 6.4 1.4-1.4-5-5 5-5-1.4-1.4Z" />
          </svg>
        </button>
      </div>

      <nav ref={desktopNavRef} className="app-sidebar-nav" aria-label="PMS10 workspace">
        <span ref={desktopHighlightRef} className="app-sidebar-sliding-highlight" aria-hidden="true" />
        {DESKTOP_NAV_GROUPS.map(({ label, itemKeys }) => {
          const items = visibleNavItems.filter((item) => itemKeys.includes(item.key))
          if (items.length === 0) return null

          return (
            <div className="app-sidebar-nav-group" role="group" aria-label={label} key={label}>
              <div className="app-sidebar-section-label" aria-hidden="true">{label}</div>
              {items.map((item) => {
                const active = isItemActive(item)
                const destination = getItemDestination(item)

                return (
                  <NavLink
                    key={item.key}
                    data-sidebar-key={item.key}
                    to={destination}
                    end={item.key === 'dashboard' || item.key === 'projects'}
                    className={['app-sidebar-link', active ? 'active' : '']
                      .filter(Boolean)
                      .join(' ')}
                    aria-current={active ? 'page' : undefined}
                    title={desktopSidebarCollapsed ? item.label : undefined}
                    onPointerEnter={() => void preloadRoute(destination)}
                    onFocus={() => void preloadRoute(destination)}
                  >
                    <span className="app-sidebar-link-icon" aria-hidden="true">
                      <AppIcon type={item.icon} />
                    </span>
                    <span className="app-sidebar-link-label">{item.label}</span>
                  </NavLink>
                )
              })}
            </div>
          )
        })}
      </nav>

      <div className="app-sidebar-user-panel" aria-label="Signed in user">
        <div className="app-sidebar-user-avatar" aria-hidden="true">
          {initials}
        </div>

        <div className="app-sidebar-user-copy">
          <strong>{displayName}</strong>
          <span>{displayRole}</span>
        </div>

        <button
          type="button"
          className="app-sidebar-user-logout"
          onClick={handleLogout}
          aria-label="Logout"
          title="Logout"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M10 4H5.8A1.8 1.8 0 0 0 4 5.8v12.4A1.8 1.8 0 0 0 5.8 20H10v-2H6V6h4V4Zm4.7 3.3-1.4 1.4 2.3 2.3H9v2h6.6l-2.3 2.3 1.4 1.4L19.4 12l-4.7-4.7Z" />
          </svg>
        </button>
      </div>

      <div className="app-sidebar-footer">
        <div className="app-sidebar-office">
          <span className="app-sidebar-office-copy">
            <strong>DILG Region X – PDMU</strong>
            <span className="app-sidebar-office-system">Project Monitoring System</span>
          </span>
        </div>
      </div>
    </aside>
  )

  const appHeader = (
    <header
      ref={headerRef}
      className={[
        'app-header',
        isScrolled ? 'app-header-scrolled' : '',
        isProjectUpdatePath(location.pathname) ? 'app-header-project-update' : '',
        isProjectDetailsPath(location.pathname) ? 'app-header-project-details' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={shellStyle}
    >
      <div className="app-header-inner">
        <NavLink
          to="/dashboard"
          end
          className="app-brand"
          aria-label="Go to dashboard"
          onPointerEnter={() => void preloadRoute('/dashboard')}
          onFocus={() => void preloadRoute('/dashboard')}
        >
          <span className="app-brand-logo-wrap">
            <img src="/dilg-logo.png" alt="DILG Logo" className="app-brand-logo" />
          </span>

          <span className="app-brand-text">
            <span className="app-brand-title">DILG X - PDMU</span>
            <span className="app-brand-subtitle">Project Monitoring System</span>
            <span className="app-brand-unit">Project Development and Management Unit</span>
          </span>
        </NavLink>

        <div className="app-desktop-page-context" aria-hidden="true">
          <span className="app-desktop-page-eyebrow">{desktopPageMeta.eyebrow}</span>
          <span className="app-desktop-page-title">{desktopPageMeta.title}</span>
        </div>

        <nav className="app-desktop-nav" aria-label="Main navigation">
          {visibleNavItems.map((item) => {
            const active = isItemActive(item)
            const destination = getItemDestination(item)

            return (
              <NavLink
                key={item.key}
                to={destination}
                end={item.key === 'dashboard' || item.key === 'projects'}
                className={['app-nav-link', active ? 'active' : '']
                  .filter(Boolean)
                  .join(' ')}
                aria-current={active ? 'page' : undefined}
                onPointerEnter={() => void preloadRoute(destination)}
                onFocus={() => void preloadRoute(destination)}
                onClick={() => setPendingMobilePath(destination)}
              >
                <span className="app-nav-icon">
                  <AppIcon type={item.icon} />
                </span>
                <span className="app-nav-label">{item.label}</span>
              </NavLink>
            )
          })}
        </nav>

        <div className="app-user-area">
          <div className="app-user-avatar" aria-hidden="true">
            {initials}
          </div>

          <div className="app-user-text">
            <span className="app-user-name">{displayName}</span>
            <span className="app-user-role">{displayRole}</span>

            <button
              type="button"
              className="app-user-logout-inline"
              onClick={handleLogout}
            >
              Logout
            </button>
          </div>

          <button type="button" className="app-logout-button" onClick={handleLogout}>
            Logout
          </button>
        </div>

        
      </div>
    </header>
  )

  const appAdvisoryTicker =
    location.pathname === '/dashboard' &&
    hasExecutiveDashboard &&
    globalDashboardView === 'executive'
      ? null
      : <AdvisoryTicker />

  const effectiveGlobalDashboardView: DashboardViewMode =
    hasExecutiveDashboard ? globalDashboardView : 'detailed'

  const showInspectionFollowUps = location.pathname === '/dashboard' &&
    globalDashboardDataSource === 'onsite' && user && auth.isApproved && profile?.is_active !== false

  const floatingDashboardSwitcher = isDesktopViewport ? (
    <div
      className="pms10-floating-view-switch"
      data-view={effectiveGlobalDashboardView}
      data-source={globalDashboardDataSource}
      aria-label="Dashboard view and project data selectors"
    >
      {location.pathname === '/dashboard' && allowsActual && (
        <nav className="pms10-floating-data-source__track" aria-label="Project data source">
          <span className="pms10-floating-data-source__thumb" aria-hidden="true" />
          <button
            type="button"
            aria-label="SubayBAYAN Official"
            aria-pressed={globalDashboardDataSource === 'official'}
            className={globalDashboardDataSource === 'official' ? 'is-active' : ''}
            onClick={() => handleGlobalDashboardDataSource('official')}
            title="SubayBAYAN Official"
          >
            S
          </button>
          <button
            type="button"
            aria-label="Actual On-Site"
            aria-pressed={globalDashboardDataSource === 'onsite'}
            className={globalDashboardDataSource === 'onsite' ? 'is-active' : ''}
            onClick={() => handleGlobalDashboardDataSource('onsite')}
            title="Actual On-Site"
          >
            A
          </button>
          <span className="pms10-floating-switch-caption" aria-hidden="true">
            <span>S - SubayBAYAN</span>
            <span>A - Actual</span>
          </span>
        </nav>
      )}
      {location.pathname === '/dashboard' && !allowsActual && <span className="pms10-official-source-label" title="Only official SubayBAYAN data is available for this account">SubayBAYAN</span>}
      <nav className="pms10-floating-view-switch__track" aria-label="Dashboard view">
        <span className="pms10-floating-view-switch__thumb" aria-hidden="true" />

        <button
          type="button"
          className={
            effectiveGlobalDashboardView === 'executive' ? 'is-active' : ''
          }
          aria-label="Executive View"
          aria-current={
            effectiveGlobalDashboardView === 'executive' ? 'page' : undefined
          }
          onClick={() => handleGlobalDashboardView('executive')}
          title={
            hasExecutiveDashboard
              ? 'Executive View'
              : 'Executive View is not available for this account'
          }
          disabled={!hasExecutiveDashboard}
        >
          E
        </button>

        <button
          type="button"
          className={
            effectiveGlobalDashboardView === 'detailed' ? 'is-active' : ''
          }
          aria-label="Detailed View"
          aria-current={
            effectiveGlobalDashboardView === 'detailed' ? 'page' : undefined
          }
          onClick={() => handleGlobalDashboardView('detailed')}
          title="Detailed View"
        >
          D
        </button>
        <span className="pms10-floating-switch-caption" aria-hidden="true">
          <span>E - Executive</span>
          <span>D - Dashboard</span>
        </span>
      </nav>
      {showInspectionFollowUps ? (
        <Suspense fallback={null}>
          <InspectionFollowUps
            key={user.id}
            defaultOpen={new URLSearchParams(location.search).has('followups')}
          />
        </Suspense>
      ) : null}
    </div>
  ) : null

  const appMobileNav = (
    <nav
      className={`app-mobile-nav ${mobileKeyboardOpen ? 'is-keyboard-open' : ''}`.trim()}
      aria-label="Mobile navigation"
      style={
        {
          '--pms10-mobile-nav-count': String(mobileNavItems.length),
          '--pms10-mobile-nav-active-index': String(activeMobileIndex),
        } as CSSProperties
      }
    >
      <div className="app-mobile-nav-scroll">
        <span className="app-mobile-nav-bubble" aria-hidden="true" />

        {mobileNavItems.map((item) => {
          const active = isItemActive(item)
          const destination = getItemDestination(item)

          return (
            <button
              key={item.key}
              type="button"
              className={['app-mobile-nav-item', active ? 'active' : '']
                .filter(Boolean)
                .join(' ')}
              aria-current={active ? 'page' : undefined}
              aria-label={item.label}
              onPointerDown={(event) => {
                if (!event.isPrimary) return
                if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return

                event.preventDefault()
                lastMobilePointerNavRef.current = {
                  path: destination,
                  at: Date.now(),
                }
                navigateMobile(item)
              }}
              onClick={() => {
                const lastPointerNavigation = lastMobilePointerNavRef.current
                const wasHandledByPointer =
                  lastPointerNavigation?.path === destination &&
                  Date.now() - lastPointerNavigation.at < 800

                if (wasHandledByPointer) return

                navigateMobile(item)
              }}
            >
              <span className="app-mobile-nav-icon">
                <AppIcon type={item.icon} />
              </span>
              <span className="app-mobile-nav-label">{item.mobileLabel}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )

  return (
    <>
      {appDesktopSidebar}
      <LogoutConfirmationDialog dialogRef={logoutDialogRef} onConfirm={confirmLogout} />
      {headerPortalReady ? createPortal(appHeader, document.body) : appHeader}
      {headerPortalReady ? createPortal(appAdvisoryTicker, document.body) : appAdvisoryTicker}
      {headerPortalReady
        ? createPortal(floatingDashboardSwitcher, document.body)
        : floatingDashboardSwitcher}

      <div
        id="dashboard-view-switch-slot"
        className="dashboard-view-switch-slot"
        aria-hidden={location.pathname !== '/dashboard'}
      />

      <div className={shellClassName} style={shellStyle}>
        <main className="app-main">{children || <Outlet />}</main>
      </div>

      {headerPortalReady ? createPortal(appMobileNav, document.body) : appMobileNav}
    </>
  )
}
