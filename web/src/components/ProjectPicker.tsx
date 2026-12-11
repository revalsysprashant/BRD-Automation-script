import { useMemo, useState } from 'react'
import type { Project } from '../services/brdService'
import './ClientPicker.css'

type ProjectPickerProps = {
  projects: Project[]
  selected: string[]
  disabled?: boolean
  emptyMessage?: string
  onChange: (selected: string[]) => void
}

/** Selection key is "client::project" so names stay unique across clients. */
export function projectKey(project: Project): string {
  return `${project.client}::${project.name}`
}

export function parseProjectKey(key: string): { client: string; name: string } {
  const idx = key.indexOf('::')
  if (idx < 0) return { client: '', name: key }
  return { client: key.slice(0, idx), name: key.slice(idx + 2) }
}

export function ProjectPicker({
  projects,
  selected,
  disabled = false,
  emptyMessage = 'Select a client to load projects.',
  onChange,
}: ProjectPickerProps) {
  const [query, setQuery] = useState('')
  const selectedSet = new Set(selected)
  const keys = projects.map(projectKey)
  const n = selected.filter((k) => keys.includes(k)).length
  const m = projects.length

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return projects
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.client.toLowerCase().includes(q),
    )
  }, [projects, query])

  const toggle = (key: string) => {
    if (disabled) return
    if (selectedSet.has(key)) {
      onChange(selected.filter((k) => k !== key))
    } else {
      onChange([...selected, key])
    }
  }

  const selectVisible = () => {
    const visibleKeys = filtered.map(projectKey)
    onChange([...new Set([...selected, ...visibleKeys])])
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
            disabled={disabled || filtered.length === 0}
            onClick={selectVisible}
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
      {projects.length === 0 ? (
        <p className="client-picker__empty" role="status">
          {emptyMessage}
        </p>
      ) : (
        <>
          <label className="client-picker__search">
            <span className="visually-hidden">Search projects</span>
            <input
              type="search"
              className="input"
              value={query}
              disabled={disabled}
              placeholder="Search projects…"
              onChange={(e) => setQuery(e.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          {filtered.length === 0 ? (
            <p className="client-picker__empty" role="status">
              No projects match “{query.trim()}”.
            </p>
          ) : (
            <ul className="client-picker__list" role="list">
              {filtered.map((project) => {
                const key = projectKey(project)
                const id = `project-${key.replace(/[^a-z0-9]+/gi, '-')}`
                const checked = selectedSet.has(key)
                return (
                  <li key={key}>
                    <label htmlFor={id} className="client-picker__item">
                      <input
                        id={id}
                        type="checkbox"
                        checked={checked}
                        disabled={disabled}
                        onChange={() => toggle(key)}
                      />
                      <span>
                        <span className="project-picker__name">
                          {project.name}
                        </span>
                        <span className="project-picker__client">
                          {project.client}
                        </span>
                      </span>
                    </label>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
    </div>
  )
}
