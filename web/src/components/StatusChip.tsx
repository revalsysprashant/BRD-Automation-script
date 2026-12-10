import type { RowStatus } from '../services/brdService'
import './StatusChip.css'

const LABELS: Record<RowStatus, string> = {
  queued: 'Queued',
  planned: 'Planned',
  downloading: 'Downloading',
  downloaded: 'Downloaded',
  skipped: 'Skipped',
  failed: 'Failed',
}

type StatusChipProps = {
  status: RowStatus
}

export function StatusChip({ status }: StatusChipProps) {
  return (
    <span className={`status-chip status-chip--${status}`}>
      <span className="status-chip__dot" aria-hidden="true" />
      <span className="status-chip__label">{LABELS[status]}</span>
    </span>
  )
}
