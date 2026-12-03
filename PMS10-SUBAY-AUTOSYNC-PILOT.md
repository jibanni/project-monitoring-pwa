# PMS10 SubayBAYAN AutoSync — Phase 1 (read-only)

The existing admin-only Project Masterlist Import page includes a desktop-only pilot (1024px and above). On mobile it is not rendered. The manual import workflow, inspection history, Actual dashboard, database schema, and access policies are unchanged.

1. Obtain permission for any automated extraction from the SubayBAYAN administrators. Confirm scope, permitted processing/storage, and reporting frequency.
2. Log in to PMS10 as an approved Admin on a desktop, open Project Registry, and open the existing Project Masterlist Import page.
3. Select **Validate both extracts** and choose the authorized legacy **FY 2024 and below (New Template)** and **FY 2025 and above (RBME)** XLS/XLSX files at once. The local browser reuses the current PMS10 parser, checks complementary layouts, source-row region and FY, duplicate codes, and file size. The results are ephemeral and never uploaded by the pilot.
4. Review any blocked checks and parser notices. Count checks are preliminary; compare both counts with the authorized portal export and check completeness across every required batch before accepting a pair. A passed check is NOT an import approval.

No credentials, OTP, cookies, automated portal requests, scheduler, API connection, or automatic database writes are included. There are no Supabase calls in the new pilot component or validation service. The local extraction proof of concept or authorized official data feed may be connected in a subsequent phase after scope/authorization, end-to-end export verification, and staging tests. Keep session credentials and real workbooks out of this public repository.

## Verify

```bash
npm ci
node --test tests/subay-autosync-validation.test.mjs tests/subay-autosync-workbooks.test.mjs
npm run build
```

The synthetic workbook test exercises the actual existing parser, not live SubayBAYAN data. Verify the pilot is absent at 1023px and below and unavailable to non-Admin accounts before expanding its functionality.
