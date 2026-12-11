import type { AiDocument } from '../services/brdService'
import './AiDocumentsPanel.css'

type AiDocumentsPanelProps = {
  items: AiDocument[]
  totalCount: number
  page: number
  totalPages: number
  pageSize?: number
  loading: boolean
  error: string | null
  onRefresh: () => void
  onPageChange: (page: number) => void
}

function formatWhen(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString()
}

function statusClass(status: string): string {
  const s = status.toLowerCase()
  if (s.includes('index') && !s.includes('fail')) return 'ai-doc-status--indexing'
  if (s.includes('ready') || s.includes('complete') || s.includes('success')) {
    return 'ai-doc-status--ready'
  }
  if (s.includes('fail') || s.includes('error')) return 'ai-doc-status--failed'
  return 'ai-doc-status--other'
}

function pageWindow(current: number, total: number): number[] {
  const maxButtons = 5
  if (total <= maxButtons) {
    return Array.from({ length: total }, (_, i) => i + 1)
  }
  let start = Math.max(1, current - 2)
  let end = start + maxButtons - 1
  if (end > total) {
    end = total
    start = Math.max(1, end - maxButtons + 1)
  }
  return Array.from({ length: end - start + 1 }, (_, i) => start + i)
}

export function AiDocumentsPanel({
  items,
  totalCount,
  page,
  totalPages,
  pageSize = 10,
  loading,
  error,
  onRefresh,
  onPageChange,
}: AiDocumentsPanelProps) {
  const from = totalCount === 0 ? 0 : (page - 1) * pageSize + 1
  const to = Math.min(page * pageSize, totalCount)
  const pages = pageWindow(page, totalPages)

  return (
    <div className="ai-docs">
      <div className="ai-docs__head">
        <p className="ai-docs__meta">
          {totalCount > 0
            ? `Showing ${from}–${to} of ${totalCount} document${totalCount === 1 ? '' : 's'}`
            : 'Uploaded BRDs appear here with indexing status'}
        </p>
        <button
          type="button"
          className="btn btn--secondary btn--compact"
          onClick={onRefresh}
          disabled={loading}
          aria-busy={loading}
        >
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {error ? (
        <p className="field__error" role="alert">
          {error}
        </p>
      ) : null}

      {items.length === 0 && !loading ? (
        <p className="ai-docs__empty" role="status">
          No documents yet. Download + upload a BRD, then refresh.
        </p>
      ) : (
        <div className="queue-scroll">
          <table className="queue-table">
            <thead>
              <tr>
                <th scope="col">Title</th>
                <th scope="col">Status</th>
                <th scope="col">Uploaded</th>
                <th scope="col">SQL</th>
              </tr>
            </thead>
            <tbody>
              {items.map((doc) => (
                <tr key={doc.id}>
                  <td>
                    <div className="ai-docs__title">{doc.title}</div>
                    <div className="queue-table__muted mono">{doc.id}</div>
                  </td>
                  <td>
                    <span
                      className={`ai-doc-status ${statusClass(doc.status)}`}
                    >
                      {doc.status}
                    </span>
                  </td>
                  <td>{formatWhen(doc.createdOn)}</td>
                  <td>{doc.usedForSqlGeneration ? 'Yes' : 'No'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totalCount > 0 ? (
        <div className="ai-docs__pager" aria-label="Documents pagination">
          <button
            type="button"
            className="btn btn--secondary btn--compact"
            disabled={loading || page <= 1}
            onClick={() => onPageChange(1)}
          >
            First
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--compact"
            disabled={loading || page <= 1}
            onClick={() => onPageChange(page - 1)}
          >
            Previous
          </button>
          <div className="ai-docs__page-nums">
            {pages.map((n) => (
              <button
                key={n}
                type="button"
                className={
                  n === page
                    ? 'ai-docs__page-btn ai-docs__page-btn--active'
                    : 'ai-docs__page-btn'
                }
                disabled={loading}
                aria-current={n === page ? 'page' : undefined}
                onClick={() => onPageChange(n)}
              >
                {n}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn btn--secondary btn--compact"
            disabled={loading || page >= totalPages}
            onClick={() => onPageChange(page + 1)}
          >
            Next
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--compact"
            disabled={loading || page >= totalPages}
            onClick={() => onPageChange(totalPages)}
          >
            Last
          </button>
        </div>
      ) : null}
    </div>
  )
}
