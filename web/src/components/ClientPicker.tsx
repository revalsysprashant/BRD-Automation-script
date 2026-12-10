import type { Client } from '../services/brdService'
import './ClientPicker.css'

type ClientPickerProps = {
  clients: Client[]
  selected: string[]
  disabled?: boolean
  onChange: (selected: string[]) => void
}

export function ClientPicker({
  clients,
  selected,
  disabled = false,
  onChange,
}: ClientPickerProps) {
  const selectedSet = new Set(selected)
  const n = selected.length
  const m = clients.length

  const toggle = (name: string) => {
    if (disabled) return
    if (selectedSet.has(name)) {
      onChange(selected.filter((c) => c !== name))
    } else {
      onChange([...selected, name])
    }
  }

  return (
    <div className="client-picker">
      <div className="client-picker__meta">
        <span>
          {n} of {m} selected
        </span>
        <div className="client-picker__actions">
          <button
            type="button"
            className="text-btn"
            disabled={disabled || n === m}
            onClick={() => onChange(clients.map((c) => c.name))}
          >
            Select all
          </button>
          <button
            type="button"
            className="text-btn"
            disabled={disabled || n === 0}
            onClick={() => onChange([])}
          >
            Clear
          </button>
        </div>
      </div>
      {clients.length === 0 ? (
        <p className="client-picker__empty" role="status">
          No clients yet. Click Find clients after Re-login.
        </p>
      ) : (
        <ul className="client-picker__list" role="list">
          {clients.map((client) => {
            const id = `client-${client.id}`
            const checked = selectedSet.has(client.name)
            return (
              <li key={client.id}>
                <label htmlFor={id} className="client-picker__item">
                  <input
                    id={id}
                    type="checkbox"
                    checked={checked}
                    disabled={disabled}
                    onChange={() => toggle(client.name)}
                  />
                  <span>{client.name}</span>
                </label>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
