# BRD Downloader UI — assumptions & plug-in points

This `web/` app is a **UI-only** shell. It does not call Playwright or download files.

## Stack (chosen because the CLI repo had no frontend)

- Vite + React 19 + TypeScript
- React Router for `/new-run`
- Plain CSS tokens (no new UI library)
- Vitest + Testing Library

## Assumptions

1. The default mock ships with **no clients / no BRDs**. The checklist stays empty until you inject a real `BrdService` (or pass `brds` into `MockBrdService` in tests).
2. When data is present, clients are derived from BRD rows (display name ↔ BRD `client`).
3. Projects and Status filters are locked as specified (all projects / Approved).
4. Date fields accept free-text `DD/MM/YYYY` in the mock; the mock does not filter by date yet.
5. Folder preview paths are virtual; nothing is written to disk.
6. With sample BRDs in tests: VST → **Skipped**; Fossil → **Failed** after 3 attempts; others → **Downloaded**. Dry run → all **Planned**.

## Re-login (managed from the UI)

Default service is **`ApiBrdService`** → local API → Playwright:

1. UI **Re-login** → `POST /api/login`
2. API runs `runInteractiveLogin()` (same code as `npm run login`)
3. Headed browser opens → you sign in → script opens **RDLC list** → saves `auth/state.json`
4. UI pill becomes **RevalERP session active**

```bash
# From repo root — starts API (:8787) + Vite UI together
npm run web:dev
```

- `GET /api/session` — reads whether `auth/state.json` has cookies  
- `POST /api/login` — interactive Playwright login  
- Set `VITE_USE_MOCK=true` to use `MockBrdService` instead (no Playwright)

## Where to plug in more of the real pipeline

1. Extend `BrdService` / `ApiBrdService` for clients + downloads (today login/session only).
2. Keep pages talking only to `BrdService`.

```tsx
// Example
<BrdServiceProvider service={new RealBrdService(apiClient)}>
  <AppRoutes />
</BrdServiceProvider>
```

## Run locally

```bash
cd web
npm install
npm run dev
npm test
```

Root convenience scripts (from repo root): `npm run web:dev`, `npm run web:test`.
