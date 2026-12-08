// Formats the hotlist as an X (Twitter) thread for the morning post. Pure functions only;
// post-hotlist.ts reads the files and talks to Buffer.
import type { HotStock } from './hotlist'

export const SITE_URL = 'https://stock-identifier.web.app'
export const X_LIMIT = 280
const POST_HOUR_UTC = { hours: 2, minutes: 30 } // 08:00 IST

type Hot = Pick<HotStock, 'symbol' | 'sector' | 'grade' | 'avgScore' | 'trigger' | 'stop' | 'riskPct' | 'target' | 'rr'> & {
  swing: Pick<HotStock['swing'], 'setup' | 'setupNote'>
}
type Trade = { mode: string; symbol: string; status: string }

// The stocks still open as new entries: a stock already bought from the hotlist is an active
// trade, not a candidate (the Hotlist page leaves it out of its table the same way).
export function candidates<T extends Hot>(stocks: T[], trades: Trade[]): T[] {
  const active = new Set(trades.filter((t) => t.mode === 'hotlist' && t.status === 'active').map((t) => t.symbol))
  return stocks.filter((s) => !active.has(s.symbol))
}

// X counts most Latin text as 1 and everything else (₹, emoji, CJK) as 2; a URL is always 23.
export function xLength(text: string): number {
  let n = 0
  for (const part of text.split(/(https?:\/\/\S+)/)) {
    if (/^https?:\/\//.test(part)) {
      n += 23
      continue
    }
    for (const ch of part) {
      const c = ch.codePointAt(0)!
      const light = c <= 0x10ff || (c >= 0x2000 && c <= 0x200d) || (c >= 0x2010 && c <= 0x201f) || (c >= 0x2032 && c <= 0x2037)
      n += light ? 1 : 2
    }
  }
  return n
}

const price = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: n >= 100 ? 0 : 2 })}`

// The trading morning after the data date: the next weekday, 08:00 IST.
export function nextMorning(asOf: string): Date {
  const d = new Date(`${asOf}T00:00:00Z`)
  do d.setUTCDate(d.getUTCDate() + 1)
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6)
  d.setUTCHours(POST_HOUR_UTC.hours, POST_HOUR_UTC.minutes, 0, 0)
  return d
}

const dayLabel = (d: Date) => d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })

function stockPost(s: Hot, i: number, total: number): string {
  const lines = [
    `${i + 1}/${total} $${s.symbol} · ${s.sector} · Grade ${s.grade}`,
    '',
    `Buy above ${price(s.trigger)}`,
    `Stop ${price(s.stop)} (${s.riskPct.toFixed(1)}% risk)`,
    `Target ${price(s.target)} · ${s.rr.toFixed(1)}R`,
  ]
  const setup = s.swing.setup ? `Setup: ${s.swing.setup}${s.swing.setupNote ? `. ${s.swing.setupNote}` : ''}` : ''
  if (!setup) return lines.join('\n')
  // The setup note is the only part long enough to break the limit: trim it if needed.
  const room = X_LIMIT - xLength([...lines, '', ''].join('\n'))
  let note = setup
  while (xLength(note) > room) note = `${note.slice(0, note.length - 2).trimEnd()}…`
  return [...lines.slice(0, 2), note, '', ...lines.slice(2)].join('\n')
}

export function buildThread(stocks: Hot[], asOf: string, regime: { regime: string }): string[] {
  const when = dayLabel(nextMorning(asOf))
  const header = [
    `Hotlist for ${when}: ${stocks.length} NSE ${stocks.length === 1 ? 'stock' : 'stocks'} strong on both the daily and weekly charts.`,
    '',
    `Market: ${regime.regime}${regime.regime === 'risk-on' ? '' : ' (size down)'}. Entry, stop and target for each below 🧵`,
    '',
    `Full screen: ${SITE_URL}`,
    'Not investment advice. Do your own research.',
  ].join('\n')
  return [header, ...stocks.map((s, i) => stockPost(s, i, stocks.length))]
}
