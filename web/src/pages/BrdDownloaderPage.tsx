import { AiDocumentsPanel } from '../components/AiDocumentsPanel'
import { ClientPicker } from '../components/ClientPicker'
import { FolderTree } from '../components/FolderTree'
import { IconRefresh, IconStop } from '../components/icons'
import { LiveLog } from '../components/LiveLog'
import { ProjectPicker } from '../components/ProjectPicker'
import { RunQueueTable } from '../components/RunQueueTable'
import { StatusPicker } from '../components/StatusPicker'
import { StatTiles } from '../components/StatTiles'
import { TabPanel } from '../components/TabPanel'
import { useBrdDownloader } from '../hooks/useBrdDownloader'
import type { BrdService } from '../services/brdService'
import './BrdDownloaderPage.css'

type BrdDownloaderPageProps = {
  service: BrdService
}

export function BrdDownloaderPage({ service }: BrdDownloaderPageProps) {
  const state = useBrdDownloader({ service })
  const busy = state.phase === 'running' || state.phase === 'dry'
  const queueCount = state.rows.length

  return (
    <div className="brd-page">
      <header className="brd-page__header">
        <div>
          <h1>Download BRDs</h1>
          <p className="brd-page__subtitle">
            Choose clients, status, and projects, review the queue, then dry-run
            or download.
          </p>
        </div>
        <div className="brd-page__session">
          <span
            className={
              state.sessionActive
                ? 'session-pill session-pill--on'
                : 'session-pill session-pill--off'
            }
            aria-live="polite"
          >
            <span className="session-pill__dot" aria-hidden="true" />
            {state.sessionActive
              ? 'RevalERP session active'
              : 'RevalERP session unactive'}
          </span>
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => void state.reLogin()}
            disabled={state.relogging || busy}
            aria-label="Re-login to RevalERP"
            aria-busy={state.relogging}
          >
            <IconRefresh />
            {state.relogging ? 'Signing in…' : 'Re-login'}
          </button>
        </div>
      </header>

      <div className="brd-page__grid">
        <section className="card filters-card" aria-labelledby="filters-heading">
          <h2 id="filters-heading">Filters</h2>

          <div className="field">
            <div className="field__label-row">
              <span className="field__label" id="clients-label">
                Clients
              </span>
              <button
                type="button"
                className="btn btn--secondary btn--compact"
                onClick={() => void state.findClients()}
                disabled={
                  busy || state.loadingClients || !state.sessionActive
                }
                aria-label="Find clients from RevalERP"
              >
                {state.loadingClients ? 'Finding…' : 'Find clients'}
              </button>
            </div>
            {!state.sessionActive ? (
              <p className="field__hint">
                Session unactive — use Re-login, then Find clients.
              </p>
            ) : null}
            {state.discoverError ? (
              <p className="field__error" role="alert">
                {state.discoverError}
              </p>
            ) : null}
            <ClientPicker
              clients={state.clients}
              selected={state.selectedClients}
              disabled={busy || state.loadingClients}
              onChange={state.setSelectedClients}
            />
          </div>

          <div className="field">
            <span className="field__label" id="projects-label">
              Projects
            </span>
            {state.loadingProjects ? (
              <p className="field__hint">Finding projects for selected clients…</p>
            ) : null}
            <ProjectPicker
              projects={state.projects}
              selected={state.selectedProjects}
              disabled={busy || state.loadingProjects}
              emptyMessage={
                state.selectedClients.length === 0
                  ? 'Select a client to load its projects.'
                  : 'No projects found for the selected client(s).'
              }
              onChange={state.setSelectedProjects}
            />
          </div>

          <div className="field">
            <span className="field__label" id="status-label">
              Status
            </span>
            <StatusPicker
              value={state.statusFilter}
              disabled={busy}
              onChange={state.setStatusFilter}
            />
          </div>

          <div className="field">
            <label className="field__label" htmlFor="output-dir">
              Save to folder
            </label>
            <div className="folder-field">
              <input
                id="output-dir"
                className="input mono"
                value={state.outputDir}
                disabled={busy || state.pickingFolder}
                onChange={(e) => state.setOutputDir(e.target.value)}
                placeholder="Choose a folder…"
                spellCheck={false}
              />
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => void state.pickFolder()}
                disabled={busy || state.pickingFolder}
                aria-label="Browse for save folder"
              >
                {state.pickingFolder ? 'Opening…' : 'Browse…'}
              </button>
            </div>
          </div>

          <div className="checks">
            <label className="check">
              <input
                type="checkbox"
                checked={state.skipExisting}
                disabled={busy}
                onChange={(e) => state.setSkipExisting(e.target.checked)}
              />
              <span>Skip files that already exist</span>
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={state.retryFailed}
                disabled={busy}
                onChange={(e) => state.setRetryFailed(e.target.checked)}
              />
              <span>Retry failed downloads up to 3 times</span>
            </label>
          </div>

          <div className="filters-card__actions">
            {state.phase === 'done' ? (
              <button
                type="button"
                className="btn btn--primary"
                onClick={state.resetRun}
              >
                Start a new run
              </button>
            ) : busy ? (
              <button
                type="button"
                className="btn btn--danger"
                onClick={() => void state.stop()}
              >
                <IconStop />
                Stop
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn--secondary"
                  disabled={!state.canStart}
                  onClick={() => void state.start(true)}
                >
                  Dry run
                </button>
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={!state.canStart}
                  onClick={() => void state.start(false)}
                >
                  {queueCount > 0
                    ? `Download ${queueCount} BRDs`
                    : 'Download BRDs'}
                </button>
                {!state.canStart ? (
                  <p className="field__hint" style={{ width: '100%', margin: 0 }}>
                    Select client(s), project(s), and a save folder
                    {!state.sessionActive ? ' (session must be active)' : ''}.
                  </p>
                ) : null}
              </>
            )}
          </div>
        </section>

        <div className="brd-page__right">
          <section className="card" aria-labelledby="progress-heading">
            <div className="progress-head">
              <h2 id="progress-heading">{state.phaseHeading}</h2>
              <p
                className="progress-head__meta"
                aria-live="polite"
                aria-atomic="true"
              >
                {state.processed} of {queueCount} BRDs processed
              </p>
            </div>
            <StatTiles counts={state.counts} />
            <div
              className="progress-bar"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={state.progressPct}
              aria-label="Download progress"
            >
              <div
                className="progress-bar__fill"
                style={{ width: `${state.progressPct}%` }}
              />
            </div>
          </section>

          <section className="card">
            <TabPanel
              tabs={[
                {
                  id: 'queue',
                  label: 'Queue',
                  panel: (
                    <RunQueueTable
                      rows={state.rows}
                      emptyMessage={
                        state.selectedClients.length === 0
                          ? `Select one or more clients to build the ${state.statusFilter} BRD queue.`
                          : `No ${state.statusFilter} BRDs for the selected clients.`
                      }
                    />
                  ),
                },
                {
                  id: 'folder',
                  label: 'Folder preview',
                  panel: (
                    <FolderTree
                      rows={state.rows}
                      outputDir={state.outputDir}
                    />
                  ),
                },
                {
                  id: 'log',
                  label: 'Live log',
                  panel: (
                    <LiveLog
                      events={state.events}
                      startedAt={state.startedAt}
                    />
                  ),
                },
                {
                  id: 'ai-docs',
                  label: 'AI workspace documents',
                  panel: (
                    <AiDocumentsPanel
                      items={state.aiDocs}
                      totalCount={state.aiDocsTotal}
                      page={state.aiDocsPage}
                      totalPages={state.aiDocsTotalPages}
                      pageSize={10}
                      loading={state.aiDocsLoading}
                      error={state.aiDocsError}
                      onRefresh={() =>
                        void state.refreshAiDocuments(state.aiDocsPage)
                      }
                      onPageChange={state.setAiDocsPage}
                    />
                  ),
                },
              ]}
            />
          </section>
        </div>
      </div>
    </div>
  )
}
