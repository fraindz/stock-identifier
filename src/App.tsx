import { useCallback, useEffect, useRef, useState } from 'react'
import { trackPageView } from './analytics'
import BreakoutPage from './BreakoutPage'
import PullbackPage from './PullbackPage'
import SectorPage from './SectorPage'
import ScreenerPage from './ScreenerPage'
import SwingPage from './SwingPage'
import TopTenDashboard from './TopTenDashboard'
import CandidatesPage from './CandidatesPage'
import QualityPage from './QualityPage'
import TrackerPage from './TrackerPage'
import HotlistPage from './HotlistPage'
import ExitNotifications from './ExitNotifications'
import { EmailSignup, SubscriptionNotice } from './EmailSignup'
import { emptyHistory, loadHistory, previousList, saveList, type History } from './history'
import type { BreakoutData, CandidatesData, Portfolio, PullbackData, QualityData, TrackerData, HotlistData, ScreenerData, SectorData, SwingData, Trend } from './types'
import './App.css'

type Page =
  | { path: string; label: string; kind: 'trend'; trend: Trend; repeat: boolean }
  | { path: string; label: string; kind: 'breakout'; group?: Group }
  | { path: string; label: string; kind: 'pullback'; group?: Group }
  | { path: string; label: string; kind: 'sectors' }
  | { path: string; label: string; kind: 'swing'; file: string; title: string; limit?: number; showLevelPercent?: boolean; group?: Group }
  | { path: string; label: string; kind: 'portfolio' }
  | { path: string; label: string; kind: 'candidates'; menu?: Menu }
  | { path: string; label: string; kind: 'quality'; file: string; title: string; menu?: Menu }
  | { path: string; label: string; kind: 'tracker' }
  | { path: string; label: string; kind: 'hotlist' }

// Grouped pages share one top-level tab (linking to the group's first page) and get a
// second row of sub-tabs while one of them is open.
type Group = 'Short-term scans'
// Menu pages and groups sit in a dropdown, placed after the plain tabs on the top-level row.
type Menu = 'Research'
const GROUP_MENU: Record<Group, Menu | undefined> = { 'Short-term scans': 'Research' }
type NavItem = { key: string; label: string; href: string; active: boolean; menu?: Menu }

const PAGES: Page[] = [
  { path: '#/hotlist', label: 'Hotlist', kind: 'hotlist' },
  { path: '#/downtrend', label: 'Downtrend', kind: 'trend', trend: 'down', repeat: false },
  { path: '#/uptrend', label: 'Uptrend', kind: 'trend', trend: 'up', repeat: false },
  { path: '#/still-downtrend', label: 'Still in downtrend', kind: 'trend', trend: 'down', repeat: true },
  { path: '#/still-uptrend', label: 'Still in uptrend', kind: 'trend', trend: 'up', repeat: true },
  { path: '#/sectors', label: 'Growing sectors', kind: 'sectors' },
  { path: '#/momentum', label: 'Momentum', kind: 'swing', file: 'momentum', title: 'Momentum', group: 'Short-term scans' },
  { path: '#/healthy-pullbacks', label: 'Healthy pullbacks', kind: 'swing', file: 'healthy-pullbacks', title: 'Healthy pullbacks', group: 'Short-term scans' },
  { path: '#/breakout-watchlist', label: 'Breakout watchlist', kind: 'swing', file: 'breakout-watchlist', title: 'Breakout watchlist', group: 'Short-term scans' },
  { path: '#/volume-surge', label: 'Volume surge', kind: 'swing', file: 'volume-surge', title: 'Volume surge', group: 'Short-term scans' },
  { path: '#/trade-plan', label: 'Trade plan', kind: 'swing', file: 'trade-plan', title: 'Trade plan', group: 'Short-term scans' },
  { path: '#/breakout', label: 'Breakout', kind: 'breakout', group: 'Short-term scans' },
  { path: '#/pullback', label: 'Pullback', kind: 'pullback', group: 'Short-term scans' },
  { path: '#/top-10-bets', label: 'Top weekly bets', kind: 'portfolio' },
  { path: '#/top-10-candidates', label: 'Top Weekly Candidates', kind: 'candidates', menu: 'Research' },
  { path: '#/rolling-swing', label: 'Rolling swing', kind: 'quality', file: 'rolling-swing', title: 'Rolling swing', menu: 'Research' },
  { path: '#/positional', label: 'Positional', kind: 'quality', file: 'positional', title: 'Positional trading', menu: 'Research' },
  { path: '#/grade-tracker', label: 'Grade tracker', kind: 'tracker' },
]
// Hidden pages still open from a direct link. Weekly Breakout and Pullback are covered,
// with scores, by the Positional tab.
const HIDDEN_PATHS = new Set([
  '#/top-10-bets',
  '#/breakout',
  '#/pullback',
  '#/downtrend',
  '#/uptrend',
  '#/sectors',
  '#/still-downtrend',
  '#/still-uptrend',
])

const pageFromHash = (): Page => {
  const hash = window.location.hash === '#/top-bets' ? '#/top-10-bets' : window.location.hash
  return PAGES.find((p) => p.path === hash) ?? PAGES[0]
}

function NavMenu({ label, items }: { label: string; items: NavItem[] }) {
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

  return (
    <div className="nav-menu" ref={ref} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-current={items.some((i) => i.active) ? 'page' : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        {label}
        <span className="nav-caret" aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="nav-menu-list">
          {items.map((i) => (
            <a key={i.key} href={i.href} aria-current={i.active ? 'page' : undefined} onClick={() => setOpen(false)}>
              {i.label}
            </a>
          ))}
        </div>
      )}
    </div>
  )
}

async function fetchJson<T>(path: string): Promise<T> {
  const r = await fetch(`${path}?refresh=${Date.now()}`, { cache: 'no-store' })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return r.json() as Promise<T>
}

// Files that may not exist yet (before the first Top 10 review) shouldn't break the page.
const fetchOptional = <T,>(path: string) => fetchJson<T>(path).catch(() => null)

function App() {
  const [page, setPage] = useState<Page>(pageFromHash)
  const [lists, setLists] = useState<Record<Trend, ScreenerData> | null>(null)
  const [breakouts, setBreakouts] = useState<BreakoutData | null>(null)
  const [pullbacks, setPullbacks] = useState<PullbackData | null>(null)
  const [sectors, setSectors] = useState<SectorData | null>(null)
  const [swingData, setSwingData] = useState<Record<string, SwingData>>({})
  const [portfolio, setPortfolio] = useState<Portfolio | null>(null)
  const [candidates, setCandidates] = useState<CandidatesData | null>(null)
  const [topTenLoaded, setTopTenLoaded] = useState(false)
  const [qualityData, setQualityData] = useState<Record<string, QualityData | null> | null>(null)
  const [tracker, setTracker] = useState<TrackerData | null | undefined>(undefined)
  const [hotlist, setHotlist] = useState<HotlistData | null | undefined>(undefined)
  const [history, setHistory] = useState<History>(emptyHistory)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const onHashChange = () => setPage(pageFromHash())
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  // Each tab gets its own title, so GA4's Pages and screens report (which ignores the
  // #/ route) can tell the tabs apart. The title must be set before the page view is sent.
  useEffect(() => {
    document.title = `${page.label} · Weekly Trend Screener`
    trackPageView(window.location.hash || '#/hotlist')
  }, [page])

  // Both lists are loaded and saved on every visit, so a week is recorded
  // whichever tab is opened.
  const loadData = useCallback(async () => {
    setError(null)
    try {
      const swingPages = PAGES.filter((p): p is Extract<Page, { kind: 'swing' }> => p.kind === 'swing')
      const qualityPages = PAGES.filter((p): p is Extract<Page, { kind: 'quality' }> => p.kind === 'quality')
      const qualityPromise = Promise.all(qualityPages.map((p) => fetchOptional<QualityData>(`/${p.file}.json`)))
      const trackerPromise = fetchOptional<TrackerData>('/grade-tracker.json')
      const hotlistPromise = fetchOptional<HotlistData>('/hotlist.json')
      const [down, up, breakout, pullback, sectorData, portfolioData, candidatesData, ...allSwingData] = await Promise.all([
        fetchJson<ScreenerData>('/downtrend.json'),
        fetchJson<ScreenerData>('/uptrend.json'),
        fetchJson<BreakoutData>('/breakout.json'),
        fetchJson<PullbackData>('/pullback.json'),
        fetchJson<SectorData>('/sectors.json'),
        fetchOptional<Portfolio>('/top-10-portfolio.json'),
        fetchOptional<CandidatesData>('/top-10-candidates.json'),
        ...swingPages.map((p) => fetchJson<SwingData>(`/${p.file}.json`)),
      ])
      await Promise.all([saveList('down', down), saveList('up', up)])
      const loadedHistory = await loadHistory()
      setHistory(loadedHistory)
      setLists({ down, up })
      setBreakouts(breakout)
      setPullbacks(pullback)
      setSectors(sectorData)
      setPortfolio(portfolioData)
      setCandidates(candidatesData)
      setTopTenLoaded(true)
      setSwingData(Object.fromEntries(swingPages.map((p, index) => [p.path, allSwingData[index]])))
      const allQualityData = await qualityPromise
      setQualityData(Object.fromEntries(qualityPages.map((p, index) => [p.path, allQualityData[index]])))
      setTracker(await trackerPromise)
      setHotlist(await hotlistPromise)
    } catch {
      setError('Could not load market data. Please try again later.')
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const content = (() => {
    if (page.kind === 'breakout') {
      return breakouts && <BreakoutPage data={breakouts} />
    }
    if (page.kind === 'pullback') {
      return pullbacks && <PullbackPage data={pullbacks} />
    }
    if (page.kind === 'sectors') {
      return sectors && <SectorPage data={sectors} />
    }
    if (page.kind === 'portfolio' || page.kind === 'candidates') {
      if (!topTenLoaded) return null
      if (page.kind === 'candidates') {
        return candidates ? <CandidatesPage data={candidates} portfolio={portfolio} /> : <p className="notice">No candidates yet: they are generated at the weekly review.</p>
      }
      if (!portfolio) return <p className="notice">The Top 10 portfolio hasn’t been created yet.</p>
      return <TopTenDashboard data={portfolio} />
    }
    if (page.kind === 'hotlist') {
      if (hotlist === undefined || !topTenLoaded) return null
      return hotlist ? <HotlistPage data={hotlist} tracker={tracker ?? null} portfolio={portfolio} /> : <p className="notice">The hotlist is generated by the next market data run.</p>
    }
    if (page.kind === 'tracker') {
      if (tracker === undefined) return null
      return tracker ? <TrackerPage data={tracker} /> : <p className="notice">The grade tracker starts with the next market data run.</p>
    }
    if (page.kind === 'quality') {
      if (!qualityData) return null
      const data = qualityData[page.path]
      return data ? <QualityPage key={page.path} data={data} title={page.title} /> : <p className="notice">No {page.label.toLowerCase()} scores yet: they are generated by the next market data run.</p>
    }
    if (page.kind === 'swing') {
      const data = swingData[page.path]
      return data && <SwingPage data={data} title={page.title} limit={page.limit} showLevelPercent={page.showLevelPercent} />
    }
    const data = lists?.[page.trend]
    return (
      data && (
        <ScreenerPage
          key={page.path}
          trend={page.trend}
          data={data}
          previous={page.repeat ? previousList(history, page.trend, data.weeks.lastWeek.start) : undefined}
        />
      )
    )
  })()

  const groupOf = (p: Page) => ('group' in p ? p.group : undefined)
  const activeGroup = groupOf(page)
  const visible = PAGES.filter((p) => !HIDDEN_PATHS.has(p.path))
  // One item per plain page and one per group (linking to its first page), in PAGES order.
  const navItems: NavItem[] = []
  for (const p of visible) {
    const group = groupOf(p)
    if (!group) navItems.push({ key: p.path, label: p.label, href: p.path, active: p.path === page.path, menu: 'menu' in p ? p.menu : undefined })
    else if (!navItems.some((i) => i.key === group))
      navItems.push({ key: group, label: group, href: p.path, active: group === activeGroup, menu: GROUP_MENU[group] })
  }
  const groups = new Set<string>(visible.map(groupOf).filter((g) => g !== undefined))
  const menus = [...new Set(navItems.map((i) => i.menu).filter((m): m is Menu => m !== undefined))]

  return (
    <main className="page">
      <div className="follow-bar">
        <span>Enjoying the screens? Follow along for updates and trade ideas.</span>
        <a href="https://x.com/candleandcarry" target="_blank" rel="noreferrer">
          Follow on X
        </a>
        <EmailSignup />
        <ExitNotifications tracker={tracker} />
      </div>
      <SubscriptionNotice />
      <nav className="tabs">
        {navItems
          .filter((i) => !i.menu)
          .map((i) => (
            <a key={i.key} href={i.href} aria-current={i.active ? 'page' : undefined}>
              {i.label}
            </a>
          ))}
        {menus.map((m) => (
          // Pages first, then groups (which open their own sub-tab row).
          <NavMenu key={m} label={m} items={navItems.filter((i) => i.menu === m && !groups.has(i.key)).concat(navItems.filter((i) => i.menu === m && groups.has(i.key)))} />
        ))}
      </nav>
      {activeGroup && (
        <nav className="tabs subtabs" aria-label={activeGroup}>
          {visible
            .filter((p) => groupOf(p) === activeGroup)
            .map((p) => (
              <a key={p.path} href={p.path} aria-current={p.path === page.path ? 'page' : undefined}>
                {p.label}
              </a>
            ))}
        </nav>
      )}
      {error ? (
        <p className="notice">{error}</p>
      ) : (
        (content ?? <p className="notice">Loading…</p>)
      )}
    </main>
  )
}

export default App
