import { useEffect, useRef, useState } from 'react'
import { formatDay, toneOf } from './format'
import { EXIT_LABEL, rText } from './tracking'
import type { TrackerData } from './types'

// Bell in the follow bar: counts Hotlist trades that exited on the latest trading day in the data
// (the previous session until the evening update runs) and lists them on click.
export default function ExitNotifications({ tracker }: { tracker: TrackerData | null | undefined }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointer = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (!tracker) return null
  const exits = tracker.trades
    .filter((t) => t.mode === 'hotlist' && t.status === 'closed' && t.exitDate === tracker.asOf)
    .sort((a, b) => a.symbol.localeCompare(b.symbol))
  const day = formatDay(tracker.asOf)

  return (
    <div className="notify" ref={ref}>
      <button
        type="button"
        className="notify-bell"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={exits.length ? `${exits.length} Hotlist exits on ${day}` : `No Hotlist exits on ${day}`}
        onClick={() => setOpen((o) => !o)}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path
            d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        {exits.length > 0 && <span className="notify-count">{exits.length}</span>}
      </button>
      {open && (
        <div className="notify-popover">
          <div className="notify-title">Hotlist exits on {day}</div>
          {exits.length === 0 ? (
            <p className="notify-empty">No Hotlist trades exited.</p>
          ) : (
            <ul>
              {exits.map((t) => (
                <li key={t.id}>
                  <strong>{t.symbol}</strong>
                  <span className="muted">{EXIT_LABEL[t.exitReason!]}</span>
                  <span className={toneOf(t.rMultiple!)}>{rText(t.rMultiple!)}</span>
                </li>
              ))}
            </ul>
          )}
          <a href="#/grade-tracker" onClick={() => setOpen(false)}>
            Open Grade tracker
          </a>
        </div>
      )}
    </div>
  )
}
