import type { Brd, RowStatus } from '../services/brdService'
import { StatusChip } from './StatusChip'
import './RunQueueTable.css'

export type QueueRow = Brd & {
  status: RowStatus
  error?: string
}

type RunQueueTableProps = {
  rows: QueueRow[]
  emptyMessage: string
}

export function RunQueueTable({ rows, emptyMessage }: RunQueueTableProps) {
  if (rows.length === 0) {
    return (
      <div className="queue-empty" role="status">
        {emptyMessage}
      </div>
    )
  }

  return (
    <div className="queue-scroll">
      <table className="queue-table">
        <thead>
          <tr>
            <th scope="col">BRD ID</th>
            <th scope="col">BRD name</th>
            <th scope="col">Client / Project</th>
            <th scope="col">Download</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="mono">{row.id}</td>
              <td>
                <div>{row.name}</div>
                {row.error ? (
                  <div className="queue-table__error">{row.error}</div>
                ) : null}
              </td>
              <td>
                <div className="queue-table__stack">
                  <span>{row.client}</span>
                  <span className="queue-table__muted">{row.project}</span>
                </div>
              </td>
              <td>
                <StatusChip status={row.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
