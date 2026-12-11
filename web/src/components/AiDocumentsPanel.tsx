import type { AiDocument } from '../services/brdService'
import './AiDocumentsPanel.css'

type AiDocumentsPanelProps = {
  items: AiDocument[]
  totalCount: number
  page: number
  totalPages: number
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

export function AiDocumentsPanel({
  items,
  totalCount,
  page,
  totalPages,
  loading,
  error,
  onRefresh,
  onPageChange,
}: AiDocumentsPanelProps) {
  return (
    <section className="card ai-docs" aria-labelledby="ai-docs-heading">
      <div className="ai-docs__head">
        <div>
          <h2 id="ai-docs-heading">AI workspace documents</h2>
          <p className="ai-docs__meta">
            {totalCount > 0
              ? `${totalCount} document${totalCount === 1 ? '' : 's'} in workspace`
              : 'Uploaded BRDs appear here with indexing status'}
          </p>
        </div>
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

      {totalPages > 1 ? (
        <div className="ai-docs__pager">
          <button
            type="button"
            className="text-btn"
            disabled={loading || page <= 1}
            onClick={() => onPageChange(page - 1)}
          >
            Previous
          </button>
          <span>
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            className="text-btn"
            disabled={loading || page >= totalPages}
            onClick={() => onPageChange(page + 1)}
          >
            Next
          </button>
        </div>
      ) : null}
    </section>
  )
}
