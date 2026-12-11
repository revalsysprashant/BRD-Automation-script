import type {
  AiDocumentsPage,
  Brd,
  BrdService,
  Client,
  Project,
  RowUpdate,
  RunEvent,
  SessionStatus,
  StartRunOptions,
} from './brdService'
import { clientsFromBrds } from './mockData'

const DEFAULT_BASE_URL =
  (import.meta.env.VITE_REVAL_BASE_URL as string | undefined) ??
  'https://revalsys.revalerp.com'

/** After login, land on the View RDLC list (same as CLI `npm run login`). */
const DEFAULT_LIST_URL =
  (import.meta.env.VITE_REVAL_LIST_URL as string | undefined) ??
  `${DEFAULT_BASE_URL}/RDLC/CreateRDLC/list`

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))
      return
    }
    const id = window.setTimeout(() => resolve(), ms)
    const onAbort = () => {
      window.clearTimeout(id)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

function event(level: RunEvent['level'], message: string): RunEvent {
  return { t: Date.now(), level, message }
}

type MockBrdServiceOptions = {
  /** Delay between row steps (ms). Use 0 in unit tests. */
  stepMs?: number
  /** Optional catalog for tests. Default is empty (no static clients). */
  brds?: Brd[]
  /** RDLC list URL opened by reLogin() (ERP may redirect through login first). */
  listUrl?: string
  /** When false, reLogin skips window.open (useful in tests). */
  openLoginWindow?: boolean
  /** Initial session flag (tests can start "logged in"). */
  sessionActive?: boolean
}

/**
 * In-browser mock. Default catalog is empty — plug in a real BrdService
 * (or pass `brds` in tests) to populate clients.
 */
export class MockBrdService implements BrdService {
  private abort: AbortController | null = null
  private readonly stepMs: number
  private readonly brds: Brd[]
  private readonly listUrl: string
  private readonly openLoginWindow: boolean
  private sessionActive: boolean

  constructor(options: MockBrdServiceOptions = {}) {
    this.stepMs = options.stepMs ?? 180
    this.brds = options.brds ?? []
    this.listUrl = options.listUrl ?? DEFAULT_LIST_URL
    this.openLoginWindow = options.openLoginWindow ?? true
    this.sessionActive = options.sessionActive ?? false
  }

  async listClients(): Promise<Client[]> {
    return clientsFromBrds(this.brds)
  }

  async discoverClients(): Promise<Client[]> {
    return clientsFromBrds(this.brds)
  }

  async discoverProjects(clients: string[]): Promise<Project[]> {
    const selected = new Set(clients)
    const seen = new Set<string>()
    const out: Project[] = []
    for (const brd of this.brds) {
      if (!selected.has(brd.client)) continue
      const key = `${brd.client}::${brd.project}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ client: brd.client, name: brd.project })
    }
    return out.sort((a, b) =>
      a.client === b.client
        ? a.name.localeCompare(b.name)
        : a.client.localeCompare(b.client),
    )
  }

  async listApprovedBrds(
    clients: string[],
    _dates?: { from?: string; to?: string },
    projects?: string[],
  ): Promise<Brd[]> {
    const selectedClients = new Set(clients)
    const projectKeys = projects?.length
      ? new Set(projects)
      : null
    return this.brds.filter((brd) => {
      if (!selectedClients.has(brd.client)) return false
      if (!projectKeys) return true
      return projectKeys.has(`${brd.client}::${brd.project}`)
    })
  }

  async getSession(): Promise<SessionStatus> {
    return { active: this.sessionActive }
  }

  async reLogin(): Promise<SessionStatus> {
    this.sessionActive = false

    // Open RDLC list directly. If not signed in, ERP shows login first,
    // then continues to the list — same destination as CLI login.
    if (this.openLoginWindow && typeof window !== 'undefined') {
      window.open(this.listUrl, '_blank', 'noopener,noreferrer')
    }

    const delay = this.stepMs > 0 ? Math.max(600, this.stepMs * 3) : 0
    if (delay > 0) {
      await sleep(delay, new AbortController().signal).catch(() => undefined)
    }

    this.sessionActive = true
    return { active: true }
  }

  async pickOutputDir(initialDir?: string): Promise<string | null> {
    // Browser mock: File System Access API when available (name only).
    const w = window as Window & {
      showDirectoryPicker?: () => Promise<{ name: string }>
    }
    if (typeof w.showDirectoryPicker === 'function') {
      try {
        const handle = await w.showDirectoryPicker()
        return initialDir
          ? `${initialDir.replace(/[/\\]+$/, '')}/${handle.name}`
          : `./${handle.name}`
      } catch {
        return null
      }
    }
    return initialDir?.trim() || './downloads'
  }

  async listAiDocuments(
    page = 1,
    pageSize = 10,
  ): Promise<AiDocumentsPage> {
    const all = Array.from({ length: 28 }, (_, i) => ({
      id: `doc-mock-${i + 1}`,
      title: `Mock_BRD_Document_${String(i + 1).padStart(2, '0')}.pdf`,
      createdOn: new Date(Date.now() - i * 60_000).toISOString(),
      status: i % 5 === 0 ? 'Indexing' : 'Ready',
      usedForSqlGeneration: false,
      recordId: null,
      externalId: null,
      metadata: null,
    }))
    const totalCount = all.length
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize))
    const safePage = Math.min(Math.max(1, page), totalPages)
    const start = (safePage - 1) * pageSize
    return {
      items: all.slice(start, start + pageSize),
      totalCount,
      page: safePage,
      pageSize,
      totalPages,
    }
  }

  async stopRun(): Promise<void> {
    this.abort?.abort()
    this.abort = null
  }

  async *startRun(
    opts: StartRunOptions,
  ): AsyncGenerator<RowUpdate | RunEvent> {
    await this.stopRun()
    const controller = new AbortController()
    this.abort = controller
    const { signal } = controller
    const started = Date.now()

    const projectKeys = opts.projects.length
      ? new Set(opts.projects)
      : null
    const queue = this.brds.filter((brd) => {
      if (!opts.clients.includes(brd.client)) return false
      if (!projectKeys) return true
      return projectKeys.has(`${brd.client}::${brd.project}`)
    })
    yield event(
      'INFO',
      opts.dryRun
        ? `Dry run started for ${queue.length} BRD(s) → ${opts.outputDir}`
        : `Download started for ${queue.length} BRD(s) → ${opts.outputDir}`,
    )

    if (queue.length === 0) {
      yield event('WARN', 'No Approved BRDs in queue')
      yield event('INFO', 'Run finished')
      this.abort = null
      return
    }

    const skipId = queue.find((b) => b.client === 'VST')?.id
    const failId = queue.find((b) => b.client === 'Fossil')?.id

    try {
      for (const brd of queue) {
        if (signal.aborted) break

        if (opts.dryRun) {
          if (this.stepMs > 0) await sleep(this.stepMs, signal)
          yield { brdId: brd.id, status: 'planned' }
          yield event('OK', `Planned ${brd.id}`)
          continue
        }

        yield { brdId: brd.id, status: 'downloading' }
        yield event('INFO', `Downloading ${brd.id}`)
        if (this.stepMs > 0) await sleep(this.stepMs * 2, signal)

        if (opts.skipExisting && brd.id === skipId) {
          yield { brdId: brd.id, status: 'skipped' }
          yield event(
            'WARN',
            `Skipped ${brd.id} — file already exists in ${opts.outputDir}`,
          )
          continue
        }

        if (brd.id === failId) {
          const attempts = Math.max(1, opts.retries)
          for (let attempt = 1; attempt <= attempts; attempt += 1) {
            if (this.stepMs > 0) await sleep(this.stepMs, signal)
            if (attempt < attempts) {
              yield event(
                'WARN',
                `Retry ${brd.id} — attempt ${attempt} of ${attempts}`,
              )
            }
          }
          const err = 'Generate PDF button not found'
          yield { brdId: brd.id, status: 'failed', error: err }
          yield event(
            'ERROR',
            `Failed ${brd.id}: ${err} (attempt ${attempts} of ${attempts})`,
          )
          continue
        }

        yield { brdId: brd.id, status: 'downloaded' }
        yield event('OK', `Downloaded ${brd.id}`)
      }

      if (signal.aborted) {
        yield event('WARN', 'Run stopped by user')
      } else {
        const secs = ((Date.now() - started) / 1000).toFixed(1)
        yield event('INFO', `Run finished in ${secs}s`)
      }
    } catch (error) {
      if ((error as Error).name !== 'AbortError') {
        yield event('ERROR', (error as Error).message)
      } else {
        yield event('WARN', 'Run stopped by user')
      }
    } finally {
      this.abort = null
    }
  }
}
