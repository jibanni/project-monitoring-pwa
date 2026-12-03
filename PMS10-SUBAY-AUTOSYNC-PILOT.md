# PMS10 Smart Import — desktop SubayBAYAN export workflow

PMS10 reads the two manually downloaded SubayBAYAN exports locally. The administrator must approve the combined review before archive or project writes. This is not an automatic login, direct portal connection, or background scheduler. OTP, passwords and cookies are never collected.

## Use

1. As an approved Admin, open Project Registry → Project Masterlist Import on a desktop (1024px and above).
2. In Smart Import, choose **Watch export folder** and grant read-only access to a dedicated folder. Chrome/Edge may restrict the Downloads folder itself; use a dedicated export folder if needed. Where directory access is unavailable, choose both extracts manually.
3. Export the FY2024-and-below **New Template** and FY2025-and-above **RBME** reports manually from SubayBAYAN into that folder. Watch mode recognizes SubayBAYAN's timestamped master_list and rbme_masterlist filenames (including Windows numbered duplicates), selects the latest report of each format, and requires the same date and a maximum 45-minute gap. It checks every 10 seconds while the page is open, and requires the pair to be stable across two scans. Choose manually if renamed or downloaded outside that window.
4. Review source and eligible counts, parser notices, region, funding-year ranges, and duplicates. Compare against the original exports and all required batches. Passing validation does not guarantee completeness.
5. Choose **Prepare combined import review**. This reads the PMS10 project registry and compares official fields. Expand changed records to see before/after values. Exact official code matches can update; unchanged records are skipped. New projects may be created. Ambiguous matches and changes to existing project identity are blocked for manual review using the existing importer.
6. Explicitly confirm the reviewed files and counts. PMS10 rechecks the comparison and stops if registry data changed. It archives the genuine source rows separately for each file, then writes only changed official fields to matching records (with a project version guard). Existing inspection/Actual records, field observations, photos and project IDs are preserved. No absent projects are deleted. Source archives are append-only. The existing importer is not transactional: a failed archive may leave partial archive rows, and a failed project update may leave other successful updates. Review errors before retrying.
7. The dashboard cache is refreshed after import. Download the applied change log (JSON) from the result, including source archive batch IDs and successful updates/creates. Reset to start again. No folder permission, credentials, or new change-log table is persisted by the feature.

## Verify

```bash
npm ci
node --test tests/subay-autosync-validation.test.mjs tests/subay-autosync-workbooks.test.mjs tests/subay-smart-import.test.mjs
npm run build
```

Unit and synthetic-workbook tests do not connect to the live portal or write production data. Verify with a real authorized Admin session, complete exports, and the staged review; only confirm after checking the counts/diffs. The normal single-file importer remains available on mobile and desktop.
