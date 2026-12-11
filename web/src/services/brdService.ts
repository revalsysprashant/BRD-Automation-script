export type Client = { id: string; name: string }

export type Brd = {
  id: string
  name: string
  client: string
  project: string
}

export type RowStatus =
  | 'queued'
  | 'planned'
  | 'downloading'
  | 'downloaded'
  | 'skipped'
  | 'failed'

export type RunEvent = {
  t: number
  level: 'INFO' | 'OK' | 'WARN' | 'ERROR'
  message: string
}

export type RowUpdate = {
  brdId: string
  status: RowStatus
  error?: string
}

export type StartRunOptions = {
  clients: string[]
  projects: string[]
  dryRun: boolean
  skipExisting: boolean
  retries: number
  outputDir: string
  /** RevalERP Status filter (Approved, Pending, …). */
  status?: string
}

export type SessionStatus = {
  active: boolean
}

export type Project = {
  name: string
  client: string
}

export type AiDocument = {
  id: string
  title: string
  createdOn: string
  status: string
  usedForSqlGeneration: boolean
  recordId: string | null
  externalId: string | null
  metadata: unknown
}

export type AiDocumentsPage = {
  items: AiDocument[]
  totalCount: number
  page: number
  pageSize: number
  totalPages: number
}

export interface BrdService {
  /** Cached/last-known clients (may be empty until discoverClients). */
  listClients(): Promise<Client[]>
  /** Playwright: read Client dropdown from View RDLC. */
  discoverClients(): Promise<Client[]>
  /** Playwright: projects for the given client names. */
  discoverProjects(clients: string[]): Promise<Project[]>
  listApprovedBrds(
    clients: string[],
    dates?: { from?: string; to?: string },
    projects?: string[],
  ): Promise<Brd[]>
  getSession(): Promise<SessionStatus>
  /** Refresh / re-authenticate the RevalERP session. */
  reLogin(): Promise<SessionStatus>
  /** Native folder dialog; null if cancelled. */
  pickOutputDir(initialDir?: string): Promise<string | null>
  /** AI workspace uploaded documents (indexing status). */
  listAiDocuments(page?: number, pageSize?: number): Promise<AiDocumentsPage>
  startRun(
    opts: StartRunOptions,
  ): AsyncIterable<RowUpdate | RunEvent>
  stopRun(): Promise<void>
}

export function isRunEvent(value: RowUpdate | RunEvent): value is RunEvent {
  return 'level' in value && 'message' in value && 't' in value
}

export function isRowUpdate(value: RowUpdate | RunEvent): value is RowUpdate {
  return 'brdId' in value && 'status' in value
}
