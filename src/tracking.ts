import { signed } from './format'
import type { TrackedTrade } from './types'

export type TrackerMode = TrackedTrade['mode']
export const MODE_LABEL: Record<TrackerMode, string> = { swing: 'Rolling swing', positional: 'Positional', hotlist: 'Hotlist' }
export const EXIT_LABEL: Record<NonNullable<TrackedTrade['exitReason']>, string> = {
  stop: 'Stop',
  trail: 'Trailing stop',
  time: 'Time stop',
  'max-hold': 'Max hold',
  thesis: 'Below 30w SMA',
  target: 'Target',
}

// Mirrors scripts/tracker.ts. Defaults match the rules for files written before they were stored.
export const CAUTION_TARGET_R = 1.7
export const BREAKEVEN_BAND_R = 0.05
export type Outcome = 'win' | 'breakeven' | 'loss'
export const outcomeOf = (r: number, band = BREAKEVEN_BAND_R): Outcome => (r > band ? 'win' : r < -band ? 'loss' : 'breakeven')

// Version 2 trades signalled outside a risk-on market are sold in full at the caution target.
export const targetROf = (t: TrackedTrade, cautionTargetR = CAUTION_TARGET_R) =>
  (t.rules ?? 1) >= 2 && t.regime !== 'risk-on' ? cautionTargetR : null
// Price the trade will actually sell at, when it has a fixed exit (otherwise the listed target, which a winner can run past).
export const exitTargetOf = (t: TrackedTrade, cautionTargetR = CAUTION_TARGET_R) => {
  const r = targetROf(t, cautionTargetR)
  return r === null || t.entry === undefined ? t.target : t.entry + r * t.r!
}

export const rText = (n: number | null) => (n === null ? '—' : `${signed(n)}R`)

// Unrealised R at the latest close (half booked at +2R counts as +1R banked).
export const openR = (t: TrackedTrade) => {
  const r = (t.lastClose - t.entry!) / t.r!
  return t.partialBooked ? 1 + 0.5 * r : r
}

// Capital and risk-per-trade inputs on the Top 10 page, kept between visits.
export const readStored = (key: string, fallback: string) => {
  try {
    return window.localStorage.getItem(key) ?? fallback
  } catch {
    return fallback
  }
}
export const store = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // storage unavailable (private window): keep the value for this visit only
  }
}
