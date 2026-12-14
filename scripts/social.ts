// Formats the hotlist as the single X (Twitter) morning post. Pure functions only;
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

// One post a day: the top names (the hotlist is sorted best first), as many as fit up to
// MAX_NAMES, and a link to the site for the rest and the full entry, stop and target.
export const MAX_NAMES = 5
export const POST_PREFIX = 'Hotlist for'

export function buildPost(stocks: Hot[], asOf: string, regime: { regime: string }): string {
  const when = dayLabel(nextMorning(asOf))
  const market = `${regime.regime}${regime.regime === 'risk-on' ? '' : ' (size down)'}`
  const compose = (n: number) => {
    const rest = stocks.length - n
    return [
      `${POST_PREFIX} ${when}: top NSE picks, strong on daily + weekly charts. Market: ${market}.`,
      '',
      ...stocks.slice(0, n).map((s) => `$${s.symbol} above ${price(s.trigger)}`),
      '',
      `${rest > 0 ? `+${rest} more. ` : ''}Entry, stop and target: ${SITE_URL}`,
      'Not investment advice.',
    ].join('\n')
  }
  for (let n = Math.min(MAX_NAMES, stocks.length); n > 1; n--) {
    const post = compose(n)
    if (xLength(post) <= X_LIMIT) return post
  }
  return compose(1)
}

// Weekly recap of the open hotlist trades, posted on Saturday morning from Friday's close.
export const WEEKLY_PREFIX = 'Hotlist active trades'
const WEEKLY_HOUR_UTC = { hours: 4, minutes: 30 } // 10:00 IST

type ActiveTrade = { mode: string; symbol: string; status: string; entry?: number; r?: number; lastClose: number; partialBooked?: boolean }

// Unrealised R at the latest close (half booked at +2R counts as +1R banked); matches src/tracking.ts.
export const openR = (t: ActiveTrade) => {
  const r = (t.lastClose - t.entry!) / t.r!
  return t.partialBooked ? 1 + 0.5 * r : r
}

export const activeTrades = <T extends ActiveTrade>(trades: T[]): T[] => trades.filter((t) => t.mode === 'hotlist' && t.status === 'active')

// Only Friday's data makes a weekly post (the Friday run and Saturday's weekly run both carry it);
// it goes out at 10:00 IST the next day. Any other day returns null.
export function weeklyMorning(asOf: string): Date | null {
  const d = new Date(`${asOf}T00:00:00Z`)
  if (d.getUTCDay() !== 5) return null
  d.setUTCDate(d.getUTCDate() + 1)
  d.setUTCHours(WEEKLY_HOUR_UTC.hours, WEEKLY_HOUR_UTC.minutes, 0, 0)
  return d
}

const rLabel = (r: number) => `${r >= 0 ? '+' : '−'}${Math.abs(r).toFixed(1)}R`

// One post: the count and how they stand, then the best names by R with their entry, as many as fit.
export function buildWeeklyPost(trades: ActiveTrade[], asOf: string): string {
  const ranked = trades.map((t) => ({ t, r: openR(t) })).sort((a, b) => b.r - a.r)
  const winners = ranked.filter((x) => x.r > 0).length
  const avg = ranked.reduce((sum, x) => sum + x.r, 0) / ranked.length
  const week = new Date(`${asOf}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  const compose = (n: number) => {
    const rest = ranked.length - n
    return [
      `${WEEKLY_PREFIX}, week ending ${week}: ${ranked.length} open, ${winners} in profit, avg ${rLabel(avg)}.`,
      '',
      ...ranked.slice(0, n).map(({ t, r }) => `$${t.symbol} ${rLabel(r)} (in at ${price(t.entry!)})`),
      '',
      `${rest > 0 ? `+${rest} more. ` : ''}Stops and targets: ${SITE_URL}`,
      'Not investment advice.',
    ].join('\n')
  }
  for (let n = Math.min(MAX_NAMES, ranked.length); n > 1; n--) {
    const post = compose(n)
    if (xLength(post) <= X_LIMIT) return post
  }
  return compose(1)
}

// The same hotlist as a daily email. The unsubscribe URL is per subscriber.
export function buildEmail(stocks: Hot[], asOf: string, regime: { regime: string }, unsubscribeUrl: string) {
  const when = dayLabel(nextMorning(asOf))
  const subject = `Hotlist for ${when}: ${stocks.length} NSE ${stocks.length === 1 ? 'stock' : 'stocks'}`
  const market = `Market: ${regime.regime}${regime.regime === 'risk-on' ? '' : ' (size down)'}.`
  const setupOf = (s: Hot) => (s.swing.setup ? `${s.swing.setup}${s.swing.setupNote ? `. ${s.swing.setupNote}` : ''}` : '')

  const text = [
    `${subject}, strong on both the daily and weekly charts.`,
    market,
    '',
    ...stocks.map((s, i) =>
      [
        `${i + 1}. ${s.symbol} · ${s.sector} · Grade ${s.grade}`,
        `   Buy above ${price(s.trigger)} · Stop ${price(s.stop)} (${s.riskPct.toFixed(1)}% risk) · Target ${price(s.target)} · ${s.rr.toFixed(1)}R`,
        setupOf(s) && `   Setup: ${setupOf(s)}`,
      ]
        .filter(Boolean)
        .join('\n'),
    ),
    '',
    `Full screen: ${SITE_URL}`,
    'Not investment advice. Do your own research.',
    `Unsubscribe: ${unsubscribeUrl}`,
  ].join('\n')

  const cell = 'padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:left;vertical-align:top'
  const num = `${cell};text-align:right;white-space:nowrap`
  const rows = stocks
    .map(
      (s) => `<tr>
  <td style="${cell}"><a href="https://www.nseindia.com/get-quotes/equity?symbol=${encodeURIComponent(s.symbol)}" style="color:#2563eb;font-weight:600;text-decoration:none">${escapeHtml(s.symbol)}</a><br><span style="color:#6b7280;font-size:12px">${escapeHtml(s.sector)} · Grade ${s.grade}</span></td>
  <td style="${num};color:#16a34a">${price(s.trigger)}</td>
  <td style="${num};color:#dc2626">${price(s.stop)}<br><span style="color:#6b7280;font-size:12px">${s.riskPct.toFixed(1)}% risk</span></td>
  <td style="${num}">${price(s.target)}<br><span style="color:#6b7280;font-size:12px">${s.rr.toFixed(1)}R</span></td>
  <td style="${cell};color:#374151;font-size:12px">${escapeHtml(setupOf(s))}</td>
</tr>`,
    )
    .join('\n')
  const head = (label: string, right = false) => `<th style="${right ? num : cell};color:#6b7280;font-size:12px;font-weight:600">${label}</th>`
  const html = `<!DOCTYPE html>
<html><body style="margin:0;padding:24px;background:#f9fafb;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#111827">
<div style="max-width:760px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:8px;padding:24px">
<h1 style="margin:0 0 6px;font-size:20px">${escapeHtml(subject)}</h1>
<p style="margin:0 0 16px;color:#4b5563;font-size:14px">Strong on both the daily and weekly charts. ${escapeHtml(market)}</p>
<table cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;font-size:14px">
<thead><tr>${head('Stock')}${head('Buy above', true)}${head('Stop', true)}${head('Target', true)}${head('Setup')}</tr></thead>
<tbody>
${rows}
</tbody>
</table>
<p style="margin:20px 0 0;font-size:14px"><a href="${SITE_URL}" style="color:#2563eb">Open the full screen</a></p>
<p style="margin:16px 0 0;color:#6b7280;font-size:12px">Not investment advice. Do your own research.<br>
You signed up for the daily hotlist email. <a href="${escapeHtml(unsubscribeUrl)}" style="color:#6b7280">Unsubscribe</a></p>
</div>
</body></html>`
  return { subject, text, html }
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
