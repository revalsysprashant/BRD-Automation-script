import {
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import './TabPanel.css'

export type TabItem = {
  id: string
  label: string
  panel: ReactNode
}

type TabPanelProps = {
  tabs: TabItem[]
  defaultTabId?: string
}

export function TabPanel({ tabs, defaultTabId }: TabPanelProps) {
  const baseId = useId()
  const [active, setActive] = useState(defaultTabId ?? tabs[0]?.id ?? '')
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = tabs.findIndex((t) => t.id === active)
    if (index < 0) return
    let next = index
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length
    if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length
    if (event.key === 'Home') next = 0
    if (event.key === 'End') next = tabs.length - 1
    if (next === index) return
    event.preventDefault()
    setActive(tabs[next]!.id)
    tabRefs.current[next]?.focus()
  }

  return (
    <div className="tab-panel">
      <div
        className="tab-panel__list"
        role="tablist"
        aria-label="Run details"
        onKeyDown={onKeyDown}
      >
        {tabs.map((tab, index) => {
          const selected = tab.id === active
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[index] = el
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${tab.id}`}
              aria-controls={`${baseId}-panel-${tab.id}`}
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              className={selected ? 'tab-panel__tab is-active' : 'tab-panel__tab'}
              onClick={() => setActive(tab.id)}
            >
              {tab.label}
            </button>
          )
        })}
      </div>
      {tabs.map((tab) => {
        const selected = tab.id === active
        return (
          <div
            key={tab.id}
            role="tabpanel"
            id={`${baseId}-panel-${tab.id}`}
            aria-labelledby={`${baseId}-tab-${tab.id}`}
            hidden={!selected}
            className="tab-panel__panel"
          >
            {tab.panel}
          </div>
        )
      })}
    </div>
  )
}
