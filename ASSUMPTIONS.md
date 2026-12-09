# Assumptions

These were made because DOM/network details for the live RevalERP instance were not available when the project was scaffolded. Adjust selectors and config after a headed dry run against your environment.

## Download control (confirmed)

Per Approved row, one-by-one:

1. On list (`/RDLC/CreateRDLC/list`) click the **BRD ID** (opens `/RDLC/CreateRDLC/modify`)
2. Click green **Generate PDF**
3. Capture the browser download event
4. Return to the list (Close or re-navigate) and continue with the next row

**Important:** RDLC Status **"Click Here"** opens `brd-workflow-popup` (workflow modal) and does **not** expose Generate PDF. Modals are dismissed automatically if they block the UI.

Files are saved under:

```text
<outputFolder>/<Client>/<Project>/<BRD_ID>_<BRD_Name>.pdf
```

`outputFolder` is chosen at runtime (prompt) or via `--output-dir`.

## File type

Expected: PDF from **Generate PDF**. Extension still follows `download.suggestedFilename()` when present.

## Results table (confirmed)

`table.emoc-pending-table` is **not** a normal row/column grid:

- Header: one `tr` / one `td.pending-table-heading-cell`
- Data: one `tr` containing many `td.pending-table-value-block` cards (~10 per page)
- Fields: `.cell.one` (BRD ID), `.cell.two` (name), `.cell.three` (client), `.cell.four` (project), `.cell.five` (status), `.cell.seven` (Click Here)
- Pagination label: `1 - 10 of 34`

## Pagination

Uses the page **Next** control with label like `1 - 10 of 34`.

## Custom dropdowns (confirmed)

Client / Project / User / Status are **Angular `ng-select`** inside `.moc-details-select`:

- Trigger: `div.moc-details-select` filtered by label text → `ng-select`
- Open: click `.ng-select-container`
- Options: `.ng-dropdown-panel .ng-option`
- Scroll host: `.ng-dropdown-panel-items.scroll-host`
- Search input: `#textSearchWord`; Search button: `#submit`

## Project refresh after Client

After selecting a Client, the page waits for a network response whose URL matches `/project/i`, then asserts the Project trigger is enabled. If your API path differs, update `waitForProjectRefresh()`.

## Auth

- `npm run login` opens a **headed** browser; you type username/password on the page
- Login succeeds when the URL leaves `/login` (5 minute timeout)
- Only `auth/state.json` (Playwright storageState) is persisted — no credentials in `.env`/terminal
- MFA/OTP can be completed manually in the same browser window during that wait
- Session reuse via `auth/state.json`; redirect to a login-like URL fails the run with a clear message

## Routes

Defaults (override in `.env`):

- `LOGIN_PATH=/login`
- `VIEW_RDLC_PATH=/RDLC/CreateRDLC/list`

## Table columns

Assumed left-to-right:

`BRD ID | BRD Name | Client | Project | Status | Created/Updated By | RDLC Status | Clone`

## Filters / allowlists

- Status defaults to `Approved`
- Empty `CLIENT_ALLOWLIST` / `PROJECT_ALLOWLIST` means **all**
- From/To dates are prompted at download runtime (or `--from-date` / `--to-date`); blank means **no date filter**
- Placeholder options like “Select”, “All”, “Please select” are excluded from discovery

## Concurrency

Default `CONCURRENCY=1` (sequential). When >1, parallelism is **one browser context per Client**, never multiple workers on one page.
