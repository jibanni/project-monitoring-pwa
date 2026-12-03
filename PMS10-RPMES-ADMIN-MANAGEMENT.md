# Shared RPMES links and AOR reporting

Only approved, active PMS10 administrators manage workbook links. The central
`pms10_rpmes_links` table is protected by administrator-only RLS policies and
the existing optional Admin Security verification. Explicit null records
preserve an administrator's cleared links.

When an administrator opens RPMES Comparison in the browser previously used
to configure links, PMS10 publishes missing browser settings to the central
table without overwriting existing central settings. If Admin Security is
required, verify the authenticator and retry. Other accounts do not migrate,
import or manage workbook links.

The authenticated `rpmes-shared` Edge Function resolves workbooks by cohort
and authorized area and filters their rows against the caller's current
profile and active assignments before returning a comparison. User requests
cannot supply workbook IDs. The dashboard uses the same reporting AOR
helper. PO engineers report on their assigned LGUs; province and HUC reports
remain independent. Existing Registry/Reports/Map read grants are unchanged.

Deploy the migration and the Edge Function before deploying the frontend.
The Edge Function imports pure TypeScript source from `src/utils` and
`src/data`; include those dependencies in its deployment bundle.

Coordinate corrections use the separately checked `pms10_correct_registry_gps`
RPC for active admins, engineers and PEOs within their AOR; field inspection
history is not rewritten.
