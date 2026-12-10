import { useEffect, useRef } from 'react'
import type { RunEvent } from '../services/brdService'
import './LiveLog.css'

type LiveLogProps = {
  events: RunEvent[]
  startedAt: number | null
}

function formatElapsed(startedAt: number | null, t: number): string {
  if (!startedAt) return '00:00'
  const secs = Math.max(0, Math.floor((t - startedAt) / 1000))
  const m = String(Math.floor(secs / 60)).padStart(2, '0')
  const s = String(secs % 60).padStart(2, '0')
  return `${m}:${s}`
}

export function LiveLog({ events, startedAt }: LiveLogProps) {
  const endRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [events.length])

  return (
    <div className="live-log" role="log" aria-live="polite" aria-relevant="additions">
      {events.length === 0 ? (
        <div className="live-log__empty">Waiting for run events…</div>
      ) : (
        events.map((ev, index) => (
          <div key={`${ev.t}-${index}`} className="live-log__line">
            <span className="live-log__time mono">
              {formatElapsed(startedAt, ev.t)}
            </span>
            <span className={`live-log__level live-log__level--${ev.level}`}>
              {ev.level}
            </span>
            <span className="live-log__msg">{ev.message}</span>
          </div>
        ))
      )}
      <div ref={endRef} />
    </div>
  )
}
