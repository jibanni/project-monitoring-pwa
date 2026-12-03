import { createClient } from 'npm:@supabase/supabase-js@2.108.2'
import { read, utils } from 'npm:xlsx@0.18.5'
import { reportingScope, canViewReportingProject } from '../../../src/utils/reportingAor.ts'
import { rpmesWorkbookSource, rpmesSourceKey, rpmesCsvUrl, parseRpmesValues, readRpmesSourceLinks, RPMES_PROVINCES, RPMES_COHORTS, type RpmesCohort, type RpmesProvince } from '../../../src/utils/rpmesStatusComparison.ts'

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { headers, status })
const version = async (id: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id))), x => x.toString(16).padStart(2, '0')).join('')

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  try {
    const authorization = req.headers.get('Authorization')
    if (!authorization?.startsWith('Bearer ')) return json({ error: 'Sign in required' }, 401)
    const url = Deno.env.get('SUPABASE_URL')!
    const userClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: userData, error: userError } = await userClient.auth.getUser()
    if (userError || !userData.user) return json({ error: 'Invalid session' }, 401)
    const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
    const uid = userData.user.id
    // Assignment tables deliberately grant SELECT to authenticated users (own
    // rows via RLS), not service_role. Use the caller's verified JWT here.
    // The privileged client is limited to the administrator-managed link table.
    const [profile, po, ro] = await Promise.all([
      userClient.from('profiles').select('role,approved,is_active,aor_level,province,huc,city,municipality').eq('id', uid).maybeSingle(),
      userClient.from('po_engineer_lgu_assignments').select('province,municipality,is_active').eq('user_id', uid).eq('is_active', true),
      userClient.from('ro_engineer_province_assignments').select('province,is_active').eq('user_id', uid).eq('is_active', true),
    ])
    if (profile.error || po.error || ro.error) {
      console.error('RPMES assignment lookup failed', { profile: profile.error?.code, po: po.error?.code, ro: ro.error?.code })
      return json({ error: 'Unable to verify assignment' }, 500)
    }
    if (profile.data?.approved !== true || profile.data.is_active === false) return json({ error: 'Account not approved' }, 403)
    const auth = { profile: profile.data, poEngineerLguAssignments: po.data || [], roEngineerProvinceAssignments: ro.data || [] }
    const scope = reportingScope(auth)
    const body = await req.json()
    const { data: linkRows, error: linksError } = await service.from('pms10_rpmes_links').select('source_key,spreadsheet_id')
    if (linksError) {
      console.error('RPMES source lookup failed', linksError.code)
      return json({ error: 'Shared RPMES links unavailable' }, 500)
    }
    const links = readRpmesSourceLinks(Object.fromEntries((linkRows || []).map(row => [row.source_key, row.spreadsheet_id])), {})
    if (body.action === 'catalog') {
      const years = new Set(RPMES_COHORTS.map(item => item.slice(0,4)))
      for (const key of Object.keys(links)) years.add(key.slice(0,4))
      if (typeof body.year === 'string' && /^20\d{2}$/.test(body.year)) years.add(body.year)
      const sources = await Promise.all([...years].flatMap(year => [year, year + '-UA']).flatMap(value =>
        scope.areas.flatMap(area => {
          const cohort = value as RpmesCohort, province = area as RpmesProvince
          const source = rpmesWorkbookSource(links, cohort, province)
          return source ? [version(source.id).then(v => ({ key: rpmesSourceKey(cohort, province), version: v, inherited: Boolean(source.inheritedFrom) }))] : []
        })))
      return json({ scope, sources })
    }
    if (body.action !== 'read' || typeof body.cohort !== 'string' || !/^20\d{2}(-UA)?$/.test(body.cohort)
      || !RPMES_PROVINCES.includes(body.area) || !scope.areas.includes(body.area)) return json({ error: 'Reporting area not authorized' }, 403)
    const province = body.area as RpmesProvince
    const cohort = body.cohort as RpmesCohort
    const source = rpmesWorkbookSource(links, cohort, province)
    if (!source) return json({ error: 'No shared link configured' }, 404)
    const response = await fetch(rpmesCsvUrl(source.id), { signal: AbortSignal.timeout(15000), redirect: 'follow' })
    if (!response.ok || !response.headers.get('content-type')?.includes('text/csv')) return json({ error: 'Workbook unavailable; verify its sharing settings' }, 502)
    const csv = await response.text()
    if (csv.length > 1_000_000) return json({ error: 'Unexpected workbook size' }, 502)
    const workbook = read(csv, {type:'string',raw:true})
    const values = utils.sheet_to_json<unknown[]>(workbook.Sheets[workbook.SheetNames[0]], {header:1,raw:true,defval:''})
    const rows = parseRpmesValues(values, province, cohort).filter(row => canViewReportingProject(row, auth))
    return json({ rows, checkedAt: new Date().toISOString(), sourceVersion: await version(source.id) })
  } catch (error) {
    console.error('RPMES scoped read failed', error instanceof Error ? error.name : 'unknown')
    return json({ error: 'Unable to read RPMES Form 2 or shared links.' }, 502)
  }
})
