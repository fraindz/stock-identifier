import { useMemo, useState } from 'react'
import { formatDay, inr, signed, toneOf } from './format'
import { StockCell } from './TableCells'
import { CAUTION_TARGET_R, EXIT_LABEL, MODE_LABEL, openR, outcomeOf, rText, type TrackerMode } from './tracking'
import type { TrackedTrade, TrackerData, TrackerSummaryRow } from './types'

type Mode = TrackerMode
type SortKey = 'recent' | 'signalNewest' | 'signalOldest' | 'exitNewest' | 'exitOldest' | 'name'
const lastActivity = (t: TrackedTrade) => t.exitDate ?? t.entryDate ?? t.addedDate
const SORTERS: Record<SortKey, (a: TrackedTrade, b: TrackedTrade) => number> = {
  recent: (a, b) => lastActivity(b).localeCompare(lastActivity(a)),
  signalNewest: (a, b) => b.addedDate.localeCompare(a.addedDate) || a.name.localeCompare(b.name),
  signalOldest: (a, b) => a.addedDate.localeCompare(b.addedDate) || a.name.localeCompare(b.name),
  // Trades that haven't exited yet go last in both directions.
  exitNewest: (a, b) => (b.exitDate ?? '').localeCompare(a.exitDate ?? '') || a.name.localeCompare(b.name),
  exitOldest: (a, b) => (a.exitDate ?? '\uffff').localeCompare(b.exitDate ?? '\uffff') || a.name.localeCompare(b.name),
  name: (a, b) => a.name.localeCompare(b.name) || b.addedDate.localeCompare(a.addedDate),
}
const STATUS_LABEL: Record<TrackedTrade['status'], string> = { watch: 'Watch', active: 'Active', closed: 'Closed', expired: 'Expired', cancelled: 'Cancelled' }
// Fewer closed trades than this and the averages are mostly noise.
const MIN_SAMPLE = 20

const num = (n: number | null, digits = 2, suffix = '') => (n === null ? '—' : `${n.toFixed(digits)}${suffix}`)
function SummaryTable({ rows }: { rows: TrackerSummaryRow[] }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th className="sticky-col">Tab · grade</th>
            <th className="num">Signals</th>
            <th className="num">Watching</th>
            <th className="num">Triggered</th>
            <th className="num">Expired</th>
            <th className="num">Cancelled</th>
            <th className="num">Trigger rate</th>
            <th className="num">Active</th>
            <th className="num">Open R (avg)</th>
            <th className="num">Closed</th>
            <th className="num">W / BE / L</th>
            <th className="num">Win rate</th>
            <th className="num">Avg R</th>
            <th className="num">Total R</th>
            <th className="num">Avg win / loss</th>
            <th className="num">Avg days held</th>
            <th className="num">Avg best R</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.mode}-${r.grade}`} className={r.grade === 'all' ? 'total-row' : undefined}>
              <td className="sticky-col">
                {MODE_LABEL[r.mode]} · {r.grade === 'all' ? 'All' : <span className={`grade grade-${r.grade}`}>{r.grade}</span>}
              </td>
              <td className="num">{r.signals}</td>
              <td className="num">{r.watching}</td>
              <td className="num">{r.triggered}</td>
              <td className="num">{r.expired}</td>
              <td className="num">{r.cancelled ?? 0}</td>
              <td className="num">{num(r.triggerRatePct, 0, '%')}</td>
              <td className="num">{r.active}</td>
              <td className={`num ${toneOf(r.openR ?? 0)}`}>{rText(r.openR)}</td>
              <td className="num">
                {r.closed}
                {r.closed > 0 && r.closed < MIN_SAMPLE && <div className="name">small sample</div>}
              </td>
              <td className="num">{r.wins === undefined ? '—' : `${r.wins} / ${r.breakevens} / ${r.losses}`}</td>
              <td className="num">{num(r.winRatePct, 0, '%')}</td>
              <td className={`num ${toneOf(r.avgR ?? 0)}`}>{rText(r.avgR)}</td>
              <td className={`num ${toneOf(r.totalR)}`}>{r.closed ? rText(r.totalR) : '—'}</td>
              <td className="num">
                {rText(r.avgWinR)} / {rText(r.avgLossR)}
              </td>
              <td className="num">{num(r.avgBarsHeld, 1)}</td>
              <td className="num">{rText(r.avgMfeR)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function StatCard({ value, label, tone }: { value: number; label: string; tone?: 'up' | 'down' }) {
  return (
    <div className="stat-card">
      <div className={tone ? `stat-value ${tone}` : 'stat-value'}>{value}</div>
      <div className="stat-label">{label}</div>
    </div>
  )
}

export default function TrackerPage({ data }: { data: TrackerData }) {
  const [mode, setMode] = useState<Mode | 'all'>('hotlist')
  const [status, setStatus] = useState<TrackedTrade['status'] | 'all'>('all')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortKey>('recent')

  const trades = useMemo(() => {
    const q = query.trim().toLowerCase()
    return data.trades
      .filter((t) => (mode === 'all' || t.mode === mode) && (status === 'all' || t.status === status))
      .filter((t) => !q || t.symbol.toLowerCase().includes(q) || t.name.toLowerCase().includes(q))
      .sort(SORTERS[sort])
  }, [data, mode, status, query, sort])

  // The stat cards count Hotlist trades only.
  const hotlist = data.trades.filter((t) => t.mode === 'hotlist')
  const closed = hotlist.filter((t) => t.status === 'closed')
  // The Closed card counts every finished signal, including those that never triggered.
  const closedCount = hotlist.filter((t) => t.status === 'closed' || t.status === 'cancelled' || t.status === 'expired').length
  const activeCount = hotlist.filter((t) => t.status === 'active').length
  const watchCount = hotlist.filter((t) => t.status === 'watch').length
  const { rules } = data
  const cautionTargetR = rules.cautionTargetR ?? CAUTION_TARGET_R
  // Same split as the summary: within ±breakevenBandR of 0R is breakeven (mostly stops moved to entry).
  const count = (ts: TrackedTrade[]) => {
    const outcomes = ts.map((t) => outcomeOf(t.rMultiple!, rules.breakevenBandR))
    return { win: outcomes.filter((o) => o === 'win').length, breakeven: outcomes.filter((o) => o === 'breakeven').length, loss: outcomes.filter((o) => o === 'loss').length }
  }
  const all = count(closed)
  const current = closed.filter((t) => (t.rules ?? 1) >= 2)
  const now = count(current)
  const firstNew = data.trades.filter((t) => (t.rules ?? 1) >= 2).map((t) => t.entryDate!).sort()[0]

  return (
    <>
      <header>
        <h1>Grade tracker</h1>
        <p className="meta">Prices as of {formatDay(data.asOf)}</p>
      </header>

      <div className="stat-cards">
        <div className="stat-group">
          <div className="stat-group-label">Hotlist signals</div>
          <div className="stat-group-cards">
            <StatCard value={hotlist.length} label="Signals" />
            <StatCard value={closedCount} label="Closed" />
            <StatCard value={activeCount} label="Active" />
            <StatCard value={watchCount} label="Watching" />
          </div>
        </div>
        <div className="stat-group">
          <div className="stat-group-label">Of {closed.length} traded and closed</div>
          <div className="stat-group-cards">
            <StatCard value={all.win} label="Wins" tone="up" />
            <StatCard value={all.breakeven} label="Breakeven" />
            <StatCard value={all.loss} label="Losses" tone="down" />
          </div>
        </div>
        <div className="stat-group">
          <div className="stat-group-label">
            Current rules{firstNew ? ` (since ${formatDay(firstNew)})` : ''}: {current.length} closed
          </div>
          <div className="stat-group-cards">
            <StatCard value={now.win} label="Wins" tone="up" />
            <StatCard value={now.breakeven} label="Breakeven" />
            <StatCard value={now.loss} label="Losses" tone="down" />
          </div>
        </div>
      </div>

      <section aria-label="Order rules">
        <p className="meta performance-note">
          Pending orders are kept automatically: a signal is cancelled when its stock falls below grade C or leaves the list,
          and expires if it doesn't trigger within {rules.swing.watchDays} trading days (swing and hotlist) or{' '}
          {rules.positional.watchDays} (positional). Hotlist signals are also cancelled when they drop off the hotlist.
        </p>
      </section>

      <h2>Do higher grades do better?</h2>
      <SummaryTable rows={data.summary} />
      <p className="meta performance-note">
        Compare A with B on <strong>Avg R</strong> (average result per closed trade, in multiples of the initial risk) and on
        win rate. Treat any row with fewer than {MIN_SAMPLE} closed trades as anecdotal. Trigger rate counts only signals
        that have either triggered or expired.
      </p>

      <div className="controls">
        <select value={mode} onChange={(e) => setMode(e.target.value as Mode | 'all')} aria-label="Tab">
          <option value="all">All lists</option>
          <option value="swing">Rolling swing</option>
          <option value="positional">Positional</option>
          <option value="hotlist">Hotlist</option>
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value as TrackedTrade['status'] | 'all')} aria-label="Status">
          <option value="all">All statuses</option>
          {Object.entries(STATUS_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <input type="search" placeholder="Search symbol or name" value={query} onChange={(e) => setQuery(e.target.value)} />
        <label>
          Sort by
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            <option value="recent">Latest activity</option>
            <option value="signalNewest">Signal date (newest)</option>
            <option value="signalOldest">Signal date (oldest)</option>
            <option value="exitNewest">Exit date (newest)</option>
            <option value="exitOldest">Exit date (oldest)</option>
            <option value="name">Stock name (A–Z)</option>
          </select>
        </label>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th className="sticky-col">Stock</th>
              <th>Tab</th>
              <th>Grade</th>
              <th>Signal</th>
              <th>Status</th>
              <th className="num">Buy above</th>
              <th>Entry</th>
              <th className="num">Stop</th>
              <th>Exit</th>
              <th className="num">Result</th>
              <th className="num">Days</th>
              <th className="num">Best</th>
              <th>Setup</th>
              <th>Market</th>
            </tr>
          </thead>
          <tbody>
            {trades.map((t) => {
              const result = t.status === 'closed' ? t.rMultiple! : t.status === 'active' ? openR(t) : null
              const breakeven = t.status === 'closed' && outcomeOf(t.rMultiple!, rules.breakevenBandR) === 'breakeven'
              return (
                <tr key={t.id}>
                  <StockCell symbol={t.symbol} name={t.name} />
                  <td>{MODE_LABEL[t.mode]}</td>
                  <td>
                    <span className={`grade grade-${t.grade}`}>{t.grade}</span> <span className="muted">{t.score.toFixed(0)}</span>
                    {t.entryDate && (t.rules ?? 1) < 2 && <div className="name">old rules</div>}
                  </td>
                  <td>{formatDay(t.addedDate)}</td>
                  <td>
                    {STATUS_LABEL[t.status]}
                    {t.endedDate && (
                      <div className="name">
                        {formatDay(t.endedDate)}
                        {t.cancelReason ? ` · ${t.cancelReason}` : ' · did not trigger'}
                      </div>
                    )}
                  </td>
                  <td className="num">{inr.format(t.trigger)}</td>
                  <td>
                    {t.entryDate ? (
                      <>
                        {inr.format(t.entry!)}
                        <div className="name">
                          {formatDay(t.entryDate)}
                          {t.entryGapPct ? ` · gap ${signed(t.entryGapPct, 1)}%` : ''}
                        </div>
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="num down">
                    {inr.format(t.stop)}
                    {t.stop !== t.initialStop && <div className="name">from {inr.format(t.initialStop)}</div>}
                  </td>
                  <td>
                    {t.exitDate ? (
                      <>
                        {inr.format(t.exitPrice!)}
                        <div className="name">
                          {formatDay(t.exitDate)} · {EXIT_LABEL[t.exitReason!]}
                        </div>
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className={`num ${breakeven ? '' : toneOf(result ?? 0)}`}>
                    {result === null ? '—' : rText(result)}
                    {breakeven && <div className="name">breakeven</div>}
                    {t.status === 'active' && <div className="name">open</div>}
                  </td>
                  <td className="num">{t.barsHeld ?? (t.status === 'watch' || t.status === 'expired' ? '—' : 0)}</td>
                  <td className="num">{t.mfeR !== undefined ? rText(t.mfeR) : '—'}</td>
                  <td>{t.setup ?? '—'}</td>
                  <td>{t.regime}</td>
                </tr>
              )
            })}
            {trades.length === 0 && (
              <tr>
                <td colSpan={14} className="empty">
                  No tracked trades match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="meta performance-note">
        Rules: a signal is bought at the close of the first later day that closes above the buy-above price; an intraday
        move above it that closes back below does not count. Swing signals expire after {rules.swing.watchDays} trading days,
        positional after {rules.positional.watchDays}. The stop moves to entry at +{rules.breakevenR}R. If the market was in
        caution (or risk-off) when the signal came, the whole position is sold at +{cautionTargetR}R. In a risk-on market,
        half is booked at +{rules.partialR}R and the rest trails the lowest low of the last {rules.swing.trailDays} days
        (swing) or {rules.positional.trailWeeks} weeks (positional and hotlist). Swing trades exit after{' '}
        {rules.swing.timeStopDays} days below +1R or {rules.swing.maxHoldDays} days in total; positional trades after{' '}
        {rules.positional.timeStopDays} days below +1R or a weekly close below the {rules.positional.thesisSmaWeeks}-week SMA.
        Results within ±{rules.breakevenBandR ?? 0.05}R count as breakeven. Trades marked “old rules” were bought before
        these rules, when a day’s high touching the buy-above price triggered the entry and every trade booked half at +
        {rules.partialR}R. Results ignore costs and slippage.
      </p>
    </>
  )
}
