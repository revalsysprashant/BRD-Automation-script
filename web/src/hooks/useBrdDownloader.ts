import { useCallback, useEffect, useMemo, useState } from 'react'
import type {
  AiDocument,
  BrdService,
  Client,
  Project,
  RowStatus,
  RunEvent,
} from '../services/brdService'
import { isRowUpdate, isRunEvent } from '../services/brdService'
import type { QueueRow } from '../components/RunQueueTable'
import type { StatCounts } from '../components/StatTiles'
import { projectKey } from '../components/ProjectPicker'

export type RunPhase = 'idle' | 'dry' | 'running' | 'done'

type UseBrdDownloaderArgs = {
  service: BrdService
}

function countsFromRows(rows: QueueRow[]): StatCounts {
  return {
    approved: rows.length,
    downloaded: rows.filter((r) => r.status === 'downloaded').length,
    skipped: rows.filter((r) => r.status === 'skipped').length,
    failed: rows.filter((r) => r.status === 'failed').length,
  }
}

export function useBrdDownloader({ service }: UseBrdDownloaderArgs) {
  const [clients, setClients] = useState<Client[]>([])
  const [selectedClients, setSelectedClients] = useState<string[]>([])
  const [projects, setProjects] = useState<Project[]>([])
  const [selectedProjects, setSelectedProjects] = useState<string[]>([])
  const [outputDir, setOutputDir] = useState('./downloads')
  const [pickingFolder, setPickingFolder] = useState(false)
  const [statusFilter, setStatusFilter] = useState('Approved')
  const [skipExisting, setSkipExisting] = useState(true)
  const [retryFailed, setRetryFailed] = useState(true)
  const [phase, setPhase] = useState<RunPhase>('idle')
  const [rows, setRows] = useState<QueueRow[]>([])
  const [events, setEvents] = useState<RunEvent[]>([])
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [processed, setProcessed] = useState(0)
  const [sessionActive, setSessionActive] = useState(false)
  const [relogging, setRelogging] = useState(false)
  const [loadingClients, setLoadingClients] = useState(false)
  const [loadingProjects, setLoadingProjects] = useState(false)
  const [discoverError, setDiscoverError] = useState<string | null>(null)
  const [aiDocs, setAiDocs] = useState<AiDocument[]>([])
  const [aiDocsTotal, setAiDocsTotal] = useState(0)
  const [aiDocsPage, setAiDocsPage] = useState(1)
  const [aiDocsTotalPages, setAiDocsTotalPages] = useState(1)
  const [aiDocsLoading, setAiDocsLoading] = useState(false)
  const [aiDocsError, setAiDocsError] = useState<string | null>(null)

  const aiDocsPageSize = 10

  const refreshAiDocuments = useCallback(
    async (page = 1) => {
      setAiDocsLoading(true)
      setAiDocsError(null)
      try {
        const data = await service.listAiDocuments(page, aiDocsPageSize)
        const totalPages = Math.max(
          1,
          data.totalPages ||
            Math.ceil((data.totalCount || 0) / (data.pageSize || aiDocsPageSize)),
        )
        setAiDocs(data.items)
        setAiDocsTotal(data.totalCount)
        setAiDocsPage(data.page)
        setAiDocsTotalPages(totalPages)
      } catch (error) {
        setAiDocsError(
          error instanceof Error
            ? error.message
            : 'Failed to load AI documents',
        )
      } finally {
        setAiDocsLoading(false)
      }
    },
    [service],
  )

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const session = await service.getSession()
      if (!cancelled) setSessionActive(session.active)
    })()
    return () => {
      cancelled = true
    }
  }, [service])

  useEffect(() => {
    void refreshAiDocuments(1)
  }, [refreshAiDocuments])

  // Poll while downloads run or documents are still indexing.
  useEffect(() => {
    const indexing = aiDocs.some((d) => /index/i.test(d.status))
    if (!indexing && phase !== 'running' && phase !== 'dry') return
    const id = window.setInterval(() => {
      void refreshAiDocuments(aiDocsPage)
    }, 8_000)
    return () => window.clearInterval(id)
  }, [aiDocs, aiDocsPage, phase, refreshAiDocuments])

  const refreshQueue = useCallback(
    async (
      selectedClientNames: string[],
      selectedProjectKeys: string[],
      resetStatuses: boolean,
    ) => {
      if (selectedClientNames.length === 0 || selectedProjectKeys.length === 0) {
        setRows([])
        setProcessed(0)
        return
      }
      const brds = await service.listApprovedBrds(
        selectedClientNames,
        undefined,
        selectedProjectKeys,
      )
      setRows((prev) => {
        const prevMap = new Map(prev.map((r) => [r.id, r]))
        return brds.map((brd) => {
          const existing = prevMap.get(brd.id)
          if (!resetStatuses && existing) {
            return { ...brd, status: existing.status, error: existing.error }
          }
          return { ...brd, status: 'queued' as RowStatus }
        })
      })
      if (resetStatuses) setProcessed(0)
    },
    [service],
  )

  useEffect(() => {
    if (phase !== 'idle') return
    void refreshQueue(selectedClients, selectedProjects, true)
  }, [selectedClients, selectedProjects, phase, refreshQueue])

  const visibleProjects = useMemo(
    () => projects.filter((p) => selectedClients.includes(p.client)),
    [projects, selectedClients],
  )

  const counts = useMemo(() => countsFromRows(rows), [rows])

  const progressPct = useMemo(() => {
    if (rows.length === 0) return 0
    if (phase === 'idle') return 0
    return Math.min(100, Math.round((processed / rows.length) * 100))
  }, [phase, processed, rows.length])

  const phaseHeading = useMemo(() => {
    switch (phase) {
      case 'dry':
        return 'Dry run in progress'
      case 'running':
        return `Downloading ${statusFilter} BRDs`
      case 'done':
        return 'Run finished'
      default:
        return 'Ready to download'
    }
  }, [phase, statusFilter])

  const findClients = async () => {
    if (loadingClients || phase === 'running' || phase === 'dry') return
    setLoadingClients(true)
    setDiscoverError(null)
    if (!startedAt) setStartedAt(Date.now())
    setEvents((prev) => [
      ...prev,
      {
        t: Date.now(),
        level: 'INFO',
        message: 'Finding clients from RevalERP View RDLC…',
      },
    ])
    try {
      const list = await service.discoverClients()
      setClients(list)
      setSelectedClients([])
      setProjects([])
      setSelectedProjects([])
      setEvents((prev) => [
        ...prev,
        {
          t: Date.now(),
          level: 'OK',
          message: `Found ${list.length} client(s)`,
        },
      ])
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to find clients'
      setDiscoverError(message)
      setEvents((prev) => [
        ...prev,
        { t: Date.now(), level: 'ERROR', message },
      ])
    } finally {
      setLoadingClients(false)
    }
  }

  const loadProjectsForClients = useCallback(
    async (clientNames: string[]) => {
      if (clientNames.length === 0) {
        setProjects([])
        setSelectedProjects([])
        return
      }
      const missing = clientNames.filter(
        (c) => !projects.some((p) => p.client === c),
      )
      if (missing.length === 0) {
        setSelectedProjects((prev) =>
          prev.filter((key) => {
            const client = key.split('::')[0] ?? ''
            return clientNames.includes(client)
          }),
        )
        return
      }

      setLoadingProjects(true)
      setDiscoverError(null)
      if (!startedAt) setStartedAt(Date.now())
      setEvents((prev) => [
        ...prev,
        {
          t: Date.now(),
          level: 'INFO',
          message: `Finding projects for: ${missing.join(', ')}`,
        },
      ])
      try {
        const found = await service.discoverProjects(missing)
        setProjects((prev) => {
          const keep = prev.filter((p) => !missing.includes(p.client))
          return [...keep, ...found]
        })
        setSelectedProjects((prev) => {
          const pruned = prev.filter((key) => {
            const client = key.split('::')[0] ?? ''
            return clientNames.includes(client)
          })
          const autoSelect = found.map(projectKey)
          return [...new Set([...pruned, ...autoSelect])]
        })
        setEvents((prev) => [
          ...prev,
          {
            t: Date.now(),
            level: 'OK',
            message: `Found ${found.length} project(s)`,
          },
        ])
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Failed to find projects'
        setDiscoverError(message)
        setEvents((prev) => [
          ...prev,
          { t: Date.now(), level: 'ERROR', message },
        ])
      } finally {
        setLoadingProjects(false)
      }
    },
    [projects, service, startedAt],
  )

  const updateSelectedClients = (next: string[]) => {
    if (phase === 'running' || phase === 'dry') return
    setSelectedClients(next)
    void loadProjectsForClients(next)
  }

  const updateSelectedProjects = (next: string[]) => {
    if (phase === 'running' || phase === 'dry') return
    setSelectedProjects(next)
  }

  const canStart = useMemo(() => {
    return (
      selectedClients.length > 0 &&
      selectedProjects.length > 0 &&
      outputDir.trim().length > 0 &&
      sessionActive
    )
  }, [selectedClients.length, selectedProjects.length, outputDir, sessionActive])

  const start = async (dryRun: boolean) => {
    if (!canStart) return

    setEvents([])
    setProcessed(0)
    setStartedAt(Date.now())
    setPhase(dryRun ? 'dry' : 'running')
    setRows((prev) =>
      prev.map((r) => ({ ...r, status: 'queued' as RowStatus, error: undefined })),
    )

    let finishedCount = 0
    try {
      for await (const item of service.startRun({
        clients: selectedClients,
        projects: selectedProjects,
        dryRun,
        skipExisting,
        retries: retryFailed ? 3 : 1,
        outputDir: outputDir.trim(),
        status: statusFilter,
      })) {
        if (isRunEvent(item)) {
          setEvents((prev) => [...prev, item])
          continue
        }
        if (isRowUpdate(item)) {
          setRows((prev) => {
            const exists = prev.some((row) => row.id === item.brdId)
            if (!exists) {
              return [
                ...prev,
                {
                  id: item.brdId,
                  name: item.brdId,
                  client: selectedClients[0] ?? '',
                  project: '',
                  status: item.status,
                  error: item.error,
                },
              ]
            }
            return prev.map((row) =>
              row.id === item.brdId
                ? {
                    ...row,
                    status: item.status,
                    error: item.error,
                  }
                : row,
            )
          })
          if (
            item.status === 'downloaded' ||
            item.status === 'skipped' ||
            item.status === 'failed' ||
            item.status === 'planned'
          ) {
            finishedCount += 1
            setProcessed(finishedCount)
          }
        }
      }
    } finally {
      setPhase('done')
      void refreshAiDocuments(1)
    }
  }

  const stop = async () => {
    await service.stopRun()
  }

  const resetRun = () => {
    setPhase('idle')
    setEvents([])
    setProcessed(0)
    setStartedAt(null)
    setRows((prev) =>
      prev.map((r) => ({ ...r, status: 'queued' as RowStatus, error: undefined })),
    )
  }

  const pickFolder = async () => {
    if (pickingFolder || phase === 'running' || phase === 'dry') return
    setPickingFolder(true)
    if (!startedAt) setStartedAt(Date.now())
    setEvents((prev) => [
      ...prev,
      {
        t: Date.now(),
        level: 'INFO',
        message:
          'Opening folder picker — check the taskbar if the dialog is behind the browser',
      },
    ])
    try {
      const path = await service.pickOutputDir(outputDir)
      if (path) {
        setOutputDir(path)
        setEvents((prev) => [
          ...prev,
          {
            t: Date.now(),
            level: 'OK',
            message: `Save folder set to ${path}`,
          },
        ])
      } else {
        setEvents((prev) => [
          ...prev,
          {
            t: Date.now(),
            level: 'WARN',
            message: 'Folder picker closed without a selection',
          },
        ])
      }
    } catch (error) {
      setEvents((prev) => [
        ...prev,
        {
          t: Date.now(),
          level: 'ERROR',
          message:
            error instanceof Error
              ? error.message
              : 'Could not open folder picker',
        },
      ])
    } finally {
      setPickingFolder(false)
    }
  }

  const reLogin = async () => {
    if (relogging) return
    setRelogging(true)
    setSessionActive(false)
    if (!startedAt) setStartedAt(Date.now())
    setEvents((prev) => [
      ...prev,
      {
        t: Date.now(),
        level: 'INFO',
        message:
          'Re-login started — a Playwright browser will open; sign in, then you land on the RDLC list',
      },
    ])
    try {
      const session = await service.reLogin()
      setSessionActive(session.active)
      setEvents((prev) => [
        ...prev,
        {
          t: Date.now(),
          level: session.active ? 'OK' : 'WARN',
          message: session.active
            ? 'RevalERP session active again — click Find clients'
            : 'Re-login finished but session is still unactive',
        },
      ])
    } catch (error) {
      setSessionActive(false)
      setEvents((prev) => [
        ...prev,
        {
          t: Date.now(),
          level: 'ERROR',
          message:
            error instanceof Error ? error.message : 'Re-login failed',
        },
      ])
    } finally {
      setRelogging(false)
    }
  }

  return {
    clients,
    loadingClients,
    findClients,
    selectedClients,
    setSelectedClients: updateSelectedClients,
    projects: visibleProjects,
    loadingProjects,
    selectedProjects,
    setSelectedProjects: updateSelectedProjects,
    discoverError,
    outputDir,
    setOutputDir,
    pickingFolder,
    pickFolder,
    statusFilter,
    setStatusFilter,
    skipExisting,
    setSkipExisting,
    retryFailed,
    setRetryFailed,
    canStart,
    phase,
    rows,
    events,
    startedAt,
    processed,
    counts,
    progressPct,
    phaseHeading,
    sessionActive,
    relogging,
    reLogin,
    start,
    stop,
    resetRun,
    aiDocs,
    aiDocsTotal,
    aiDocsPage,
    aiDocsTotalPages,
    aiDocsLoading,
    aiDocsError,
    refreshAiDocuments,
    setAiDocsPage: (page: number) => {
      setAiDocsPage(page)
      void refreshAiDocuments(page)
    },
  }
}
