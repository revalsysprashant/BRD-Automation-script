import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config();

function envBool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw.toLowerCase());
}

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : fallback;
}

function envList(name: string): string[] {
  const raw = process.env[name];
  if (!raw?.trim()) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export type DownloadTrigger = 'brdId' | 'rdlcClickHere';

export interface AppConfig {
  baseUrl: string;
  loginPath: string;
  viewRdlcPath: string;
  headless: boolean;
  concurrency: number;
  outputDir: string;
  artifactsDir: string;
  authStatePath: string;
  manifestJsonPath: string;
  manifestCsvPath: string;
  statusFilter: string;
  clientAllowlist: string[];
  projectAllowlist: string[];
  fromDate: string;
  toDate: string;
  downloadTrigger: DownloadTrigger;
  logLevel: string;
  brdUploadEnabled: boolean;
  brdUploadUrl: string;
  brdUploadToken: string;
  brdUploadCookie: string;
  brdUploadConcurrency: number;
  /** AI workspace documents list URL (defaults from upload URL). */
  brdDocumentsUrl: string;
  brdDocumentsPageSize: number;
}

function parseDownloadTrigger(raw: string | undefined): DownloadTrigger {
  // Default brdId: opens /CreateRDLC/modify where Generate PDF lives.
  // rdlcClickHere opens brd-workflow-popup modal (no Generate PDF).
  const v = (raw ?? 'brdId').trim();
  if (v === 'rdlcClickHere' || v === 'brdId') return v;
  throw new Error(
    `Invalid DOWNLOAD_TRIGGER="${raw}". Use "brdId" or "rdlcClickHere".`,
  );
}

export const config: AppConfig = {
  baseUrl: (process.env.BASE_URL ?? '').replace(/\/$/, ''),
  loginPath: process.env.LOGIN_PATH ?? '/login',
  viewRdlcPath: process.env.VIEW_RDLC_PATH ?? '/RDLC/CreateRDLC/list',
  headless: envBool('HEADLESS', true),
  concurrency: Math.max(1, envInt('CONCURRENCY', 1)),
  outputDir: process.env.OUTPUT_DIR ?? 'downloads',
  artifactsDir: process.env.ARTIFACTS_DIR ?? 'artifacts',
  authStatePath: process.env.AUTH_STATE_PATH ?? path.join('auth', 'state.json'),
  manifestJsonPath:
    process.env.MANIFEST_JSON_PATH ?? path.join('downloads', 'manifest.json'),
  manifestCsvPath:
    process.env.MANIFEST_CSV_PATH ?? path.join('downloads', 'manifest.csv'),
  // Always default to Approved; never prompt the user for status.
  statusFilter: (process.env.STATUS_FILTER ?? 'Approved').trim() || 'Approved',
  clientAllowlist: envList('CLIENT_ALLOWLIST'),
  projectAllowlist: envList('PROJECT_ALLOWLIST'),
  // Date range is prompted at runtime (or set via CLI) — not from .env
  fromDate: '',
  toDate: '',
  downloadTrigger: parseDownloadTrigger(process.env.DOWNLOAD_TRIGGER),
  logLevel: process.env.LOG_LEVEL ?? 'info',
  brdUploadEnabled: envBool('BRD_UPLOAD_ENABLED', true),
  brdUploadUrl: (
    process.env.BRD_UPLOAD_URL ??
    'https://ai.revalsys.com/api/chat/brd-testing/upload'
  ).trim(),
  brdUploadToken: (process.env.BRD_UPLOAD_TOKEN ?? '').trim(),
  brdUploadCookie: (process.env.BRD_UPLOAD_COOKIE ?? '').trim(),
  brdUploadConcurrency: Math.max(1, envInt('BRD_UPLOAD_CONCURRENCY', 3)),
  brdDocumentsUrl: (process.env.BRD_DOCUMENTS_URL ?? '').trim(),
  brdDocumentsPageSize: Math.max(1, envInt('BRD_DOCUMENTS_PAGE_SIZE', 20)),
};

/** Upload runs only when enabled and a bearer token is configured. */
export function isBrdUploadConfigured(): boolean {
  return (
    config.brdUploadEnabled &&
    Boolean(config.brdUploadUrl) &&
    Boolean(config.brdUploadToken)
  );
}

export function assertConfigForLogin(): void {
  if (!config.baseUrl) {
    throw new Error(
      'Missing BASE_URL. Copy .env.example to .env and set it. Login opens a browser for credentials.',
    );
  }
}

export function assertConfigForDownload(): void {
  if (!config.baseUrl) {
    throw new Error('Missing BASE_URL. Copy .env.example to .env and set it.');
  }
}

export interface CliOverrides {
  client?: string;
  project?: string;
  dryRun?: boolean;
  headed?: boolean;
  status?: string;
  fromDate?: string;
  toDate?: string;
  outputDir?: string;
}

export function applyCliOverrides(overrides: CliOverrides): void {
  if (overrides.headed) {
    (config as { headless: boolean }).headless = false;
  }
  if (overrides.status) {
    (config as { statusFilter: string }).statusFilter = overrides.status;
  }
  if (overrides.client) {
    (config as { clientAllowlist: string[] }).clientAllowlist = [
      overrides.client,
    ];
  }
  if (overrides.project) {
    (config as { projectAllowlist: string[] }).projectAllowlist = [
      overrides.project,
    ];
  }
  if (overrides.fromDate !== undefined) {
    (config as { fromDate: string }).fromDate = overrides.fromDate;
  }
  if (overrides.toDate !== undefined) {
    (config as { toDate: string }).toDate = overrides.toDate;
  }
  if (overrides.outputDir) {
    setOutputDir(overrides.outputDir);
  }
}

export function setDateRange(fromDate: string, toDate: string): void {
  (config as { fromDate: string }).fromDate = fromDate;
  (config as { toDate: string }).toDate = toDate;
}

export function setOutputDir(outputDir: string): void {
  const trimmed = outputDir.trim();
  if (!trimmed) {
    throw new Error('OUTPUT folder cannot be empty');
  }
  (config as { outputDir: string }).outputDir = trimmed;
  // Keep manifests next to downloads unless explicitly overridden via env.
  if (!process.env.MANIFEST_JSON_PATH) {
    (config as { manifestJsonPath: string }).manifestJsonPath = path.join(
      trimmed,
      'manifest.json',
    );
  }
  if (!process.env.MANIFEST_CSV_PATH) {
    (config as { manifestCsvPath: string }).manifestCsvPath = path.join(
      trimmed,
      'manifest.csv',
    );
  }
}
