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

type SessionResponse = SessionStatus & {
  authStatePath?: string
  updatedAt?: string | null
  error?: string
  listUrl?: string
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, {
      ...init,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    })
  } catch {
    throw new Error(
      'Cannot reach the local API. Restart with npm run web:dev (API + UI).',
    )
  }

  const data = (await res.json().catch(() => ({}))) as T & {
    error?: string
    routes?: string[]
  }
  if (!res.ok) {
    const hint =
      data.routes?.length && /no route/i.test(data.error ?? '')
        ? ` Restart npm run web:dev so the API loads new routes.`
        : ''
    throw new Error(
      (data.error ?? `Request failed (${res.status})`) + hint,
    )
  }
  return data
}

/**
 * Local API bridge: login + client/project discovery + download via Playwright.
 */
export class ApiBrdService implements BrdService {
  private abort: AbortController | null = null
  private cachedClients: Client[] = []

  async listClients(): Promise<Client[]> {
    return [...this.cachedClients]
  }

  async discoverClients(): Promise<Client[]> {
    const data = await api<{ clients: Client[] }>('/api/clients/discover', {
      method: 'POST',
    })
    this.cachedClients = data.clients ?? []
    return [...this.cachedClients]
  }

  async discoverProjects(clients: string[]): Promise<Project[]> {
    const data = await api<{ projectsByClient: Record<string, string[]> }>(
      '/api/projects/discover',
      {
        method: 'POST',
        body: JSON.stringify({ clients }),
      },
    )
    const out: Project[] = []
    for (const [client, projects] of Object.entries(data.projectsByClient ?? {})) {
      for (const name of projects) {
        out.push({ client, name })
      }
    }
    return out
  }

  async listApprovedBrds(
    _clients: string[],
    _dates?: { from?: string; to?: string },
    _projects?: string[],
  ): Promise<Brd[]> {
    return []
  }

  async getSession(): Promise<SessionStatus> {
    const data = await api<SessionResponse>('/api/session')
    return { active: Boolean(data.active) }
  }

  async reLogin(): Promise<SessionStatus> {
    const data = await api<SessionResponse>('/api/login', { method: 'POST' })
    return { active: Boolean(data.active) }
  }

  async pickOutputDir(initialDir?: string): Promise<string | null> {
    const data = await api<{ path: string | null; cancelled?: boolean }>(
      '/api/pick-folder',
      {
        method: 'POST',
        body: JSON.stringify({ initialDir }),
      },
    )
    return data.path ?? null
  }

  async listAiDocuments(
    page = 1,
    pageSize = 10,
  ): Promise<AiDocumentsPage> {
    const qs = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
    })
    return api<AiDocumentsPage>(`/api/ai/documents?${qs}`)
  }

  async stopRun(): Promise<void> {
    this.abort?.abort()
    this.abort = null
  }

  async *startRun(
    opts: StartRunOptions,
  ): AsyncGenerator<RowUpdate | RunEvent> {
    this.abort?.abort()
    const controller = new AbortController()
    this.abort = controller

    let res: Response
    try {
      res = await fetch('/api/download/start', {
        method: 'POST',
        headers: {
          Accept: 'application/x-ndjson',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          clients: opts.clients,
          projects: opts.projects,
          dryRun: opts.dryRun,
          outputDir: opts.outputDir,
          skipExisting: opts.skipExisting,
          retries: opts.retries,
          status: opts.status,
        }),
        signal: controller.signal,
      })
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        yield {
          t: Date.now(),
          level: 'WARN',
          message: 'Download stopped',
        }
        return
      }
      throw new Error(
        'Cannot reach the local API. Restart with npm run web:dev (API + UI).',
      )
    }

    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      throw new Error(data.error ?? `Download failed (${res.status})`)
    }

    if (!res.body) {
      yield {
        t: Date.now(),
        level: 'ERROR',
        message: 'Download API returned an empty body',
      }
      return
    }

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed) continue
        try {
          const parsed = JSON.parse(trimmed) as Record<string, unknown>
          if (
            typeof parsed.brdId === 'string' &&
            typeof parsed.status === 'string' &&
            parsed.level === undefined
          ) {
            yield parsed as unknown as RowUpdate
          } else {
            yield parsed as unknown as RunEvent
          }
        } catch {
          yield {
            t: Date.now(),
            level: 'WARN',
            message: trimmed,
          }
        }
      }
    }

    const last = buffer.trim()
    if (last) {
      try {
        yield JSON.parse(last) as RunEvent
      } catch {
        yield { t: Date.now(), level: 'INFO', message: last }
      }
    }

    this.abort = null
  }
}
