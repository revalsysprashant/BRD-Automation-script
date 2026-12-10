# RevalERP — Approved BRD Downloader

Production-oriented Playwright (TypeScript) automation for **Requirement Document Life Cycle → View RDLC**. It discovers every Client/Project, filters **Status = Approved**, downloads each BRD, and stores files as:

```text
downloads/
  <ClientName>/
    <ProjectName>/
      <BRD_ID>_<BRD_Name>.<ext>
```

## Prerequisites

- Node.js 20+
- Access to the internal RevalERP URL
- Valid ERP credentials (for one-time login only)

## Setup

```bash
cd "d:\Automation Write script"
npm install
npx playwright install chromium
copy .env.example .env
```

Edit `.env`:

- `BASE_URL` — ERP origin (no trailing slash)
- `LOGIN_PATH` / `VIEW_RDLC_PATH` — adjust if your routes differ
- `DOWNLOAD_TRIGGER` — `brdId` (default) or `rdlcClickHere` (**confirm which control downloads the file**)

Do **not** put username/password or From/To dates in `.env`. Login uses the browser UI; dates are prompted at download time.

## First-time login (session reuse)

```bash
npm run login
```

A browser window opens on the login page. Type your username and password there and sign in. When the app leaves the login URL, the script saves `auth/state.json` and closes the browser. No credentials are stored in `.env` or the terminal.

The download runner **reuses** that session. If it expires, the run fails with:

`Session expired or not authenticated: redirected to login. Re-run npm run login...`

## Download

```bash
# Full run — auto ALL clients × ALL projects, Status=Approved
# Prompts: native folder dialog for local storage root
# Saves: <folder>\<Client>\<Project>\<BRD_ID>_<BRD_Name>.pdf
# Per row: BRD ID → Generate PDF → save → next page
npm run download

# Dry-run — list planned downloads, no files written
npm run download -- --dry-run

# Limit scope / non-interactive options
npm run download -- --client "Acme Corp" --project "Portal"
npm run download -- --output-dir "D:\BRD-PDFs"
npm run download -- --from-date 2024-01-01 --to-date 2024-12-31
npm run download -- --headed

# Env allowlists also work (comma-separated)
# CLIENT_ALLOWLIST=Acme Corp
# PROJECT_ALLOWLIST=Portal,Mobile
```

### Idempotency / resume

- Existing non-empty files under `downloads/<Client>/<Project>/` are **skipped**
- Progress is recorded in `downloads/manifest.json` and `downloads/manifest.csv`
- A killed-and-restarted run continues remaining items only

### Output example

```text
downloads/
  Acme Corp/
    Portal/
      BRD-1042_Customer_Onboarding.pdf
      BRD-1088_Payments_v2.docx
  Beta Inc/
    Mobile App/
      BRD-2201_Push_Notifications.pdf
  manifest.json
  manifest.csv
```

### Artifacts on failure

Per failed BRD (after up to 3 retries with backoff):

```text
artifacts/
  <Client>__<Project>__<BRD_ID>__<timestamp>.png
  <Client>__<Project>__<BRD_ID>__<timestamp>.error.txt
```

## Web UI

Vite + React screen in [`web/`](web/). **Re-login** runs the same Playwright flow as `npm run login` (API bridge on port 8787), then opens the RDLC list and saves `auth/state.json`. See [`web/UI_ASSUMPTIONS.md`](web/UI_ASSUMPTIONS.md).

```bash
npm run web:dev    # API + UI together
npm run web:test
```

## Scripts

| Command | Purpose |
|---|---|
| `npm run login` | One-time auth → `auth/state.json` |
| `npm run download` | Discover, filter, download Approved BRDs |
| `npm test` | Unit tests (sanitize, retry, manifest) |
| `npm run typecheck` | TypeScript check |
| `npm run web:dev` | UI + API (Re-login = Playwright login) |
| `npm run web:api` | API only (`:8787`) |
| `npm run web:test` | UI component tests |

## Architecture

```text
src/
  auth/login.ts              One-time login
  download/run.ts            Main runner + CLI
  pages/LoginPage.ts
  pages/ViewRdlcPage.ts      Filters, table, pagination
  components/CustomDropdown.ts
  services/DownloadService.ts
  services/Manifest.ts
  utils/sanitize.ts
  utils/retry.ts
  config.ts
```

- Selectors prefer `getByRole` / `getByLabel` / `getByText`
- Custom dropdowns scroll virtualized lists until options stabilize
- Search waits on network/DOM settle (no `waitForTimeout`)
- Default concurrency is **1**; if raised, parallelism is **per Client** (separate browser contexts)

## Troubleshooting

| Symptom | What to try |
|---|---|
| Redirected to login | `npm run login` again; check `auth/state.json` exists |
| Dropdown finds 0 options | Run `--headed`, inspect option roles/classes; update `CustomDropdown` |
| Project list empty after Client | Confirm project API URL pattern in `waitForProjectRefresh()` |
| Download event never fires | Toggle `DOWNLOAD_TRIGGER`; confirm the real control in ASSUMPTIONS.md |
| No records for a pair | Expected — logged and skipped cleanly |
| Wrong file extension | Server `Content-Disposition` drives `suggestedFilename` |

See **[ASSUMPTIONS.md](./ASSUMPTIONS.md)** for DOM/network assumptions that may need tuning against your environment.
