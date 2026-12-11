import { useId, useState } from 'react'
import './StatusPicker.css'

/** Typical RevalERP View RDLC Status dropdown values. */
export const BRD_STATUS_OPTIONS = [
  'Approved',
  'Pending',
  'Rejected',
  'Draft',
  'Submitted',
  'In Progress',
  'Cancelled',
] as const

export type BrdStatusOption = (typeof BRD_STATUS_OPTIONS)[number]

type StatusPickerProps = {
  value: string
  disabled?: boolean
  options?: readonly string[]
  onChange: (status: string) => void
}

export function StatusPicker({
  value,
  disabled = false,
  options = BRD_STATUS_OPTIONS,
  onChange,
}: StatusPickerProps) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const list = options.includes(value) ? options : [value, ...options]

  return (
    <div className={`status-picker${open ? ' status-picker--open' : ''}`}>
      <button
        type="button"
        className="status-picker__toggle"
        disabled={disabled}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="status-picker__value">{value || 'Select status'}</span>
        <span className="status-picker__chevron" aria-hidden="true">
          {open ? '▴' : '▾'}
        </span>
      </button>
      {open ? (
        <ul id={panelId} className="status-picker__list" role="listbox">
          {list.map((status) => {
            const selected = status === value
            return (
              <li key={status} role="option" aria-selected={selected}>
                <button
                  type="button"
                  className={
                    selected
                      ? 'status-picker__option status-picker__option--selected'
                      : 'status-picker__option'
                  }
                  disabled={disabled}
                  onClick={() => {
                    onChange(status)
                    setOpen(false)
                  }}
                >
                  {status}
                </button>
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}
