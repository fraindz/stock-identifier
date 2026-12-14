// Run: npm run test:social
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildEmail, buildPost, buildWeeklyPost, candidates, MAX_NAMES, nextMorning, weeklyMorning, X_LIMIT, xLength } from './social'

const hot = (symbol: string, setupNote = 'Closed 1.7% above the 20-day high on 1.3× volume') => ({
  symbol,
  sector: 'Industrials',
  grade: 'B' as const,
  avgScore: 72,
  trigger: 2650.29,
  stop: 2445.27,
  riskPct: 7.74,
  target: 3265.34,
  rr: 3,
  swing: { setup: 'breakout', setupNote },
})

test('leaves out stocks already bought from the hotlist', () => {
  const trades = [
    { mode: 'hotlist', symbol: 'A', status: 'active' },
    { mode: 'hotlist', symbol: 'B', status: 'watch' },
    { mode: 'swing', symbol: 'C', status: 'active' },
  ]
  assert.deepEqual(candidates([hot('A'), hot('B'), hot('C')], trades).map((s) => s.symbol), ['B', 'C'])
})

test('posts at 08:00 IST on the next weekday', () => {
  assert.equal(nextMorning('2026-12-07').toISOString(), '2026-12-08T02:30:00.000Z') // Mon -> Tue
  assert.equal(nextMorning('2026-12-04').toISOString(), '2026-12-07T02:30:00.000Z') // Fri -> Mon
})

test('counts X weights: URLs as 23, rupee and emoji as 2', () => {
  assert.equal(xLength('ab https://example.com/very/long/path'), 3 + 23)
  assert.equal(xLength('₹1'), 3)
  assert.equal(xLength('🧵'), 2)
})

test('one post with the top names in order, the rest counted, within the limit', () => {
  const stocks = ['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF', 'GGG'].map((s) => hot(s))
  const post = buildPost(stocks, '2026-12-07', { regime: 'caution' })
  assert.ok(xLength(post) <= X_LIMIT, `${xLength(post)}: ${post}`)
  assert.match(post, /^Hotlist for Tue, 8 Dec: top NSE picks/)
  assert.match(post, /\(size down\)/)
  const shown = [...post.matchAll(/\$([A-Z]+) above/g)].map((m) => m[1])
  assert.equal(shown.length, MAX_NAMES, shown.join(','))
  assert.deepEqual(shown, stocks.slice(0, shown.length).map((s) => s.symbol))
  assert.match(post, new RegExp(`\\+${stocks.length - shown.length} more`))
})

test('lists every name when few, with no "more" line', () => {
  const post = buildPost([hot('AAA'), hot('BBB')], '2026-12-07', { regime: 'risk-on' })
  assert.match(post, /\$AAA/)
  assert.match(post, /\$BBB/)
  assert.doesNotMatch(post, /more\./)
  assert.doesNotMatch(post, /size down/)
})

test('email lists every stock, escapes HTML and carries the unsubscribe link', () => {
  const url = 'https://stock-identifier.web.app/?unsubscribe=abc'
  const email = buildEmail([hot('A'), hot('B', '<b>note</b>')], '2026-12-04', { regime: 'risk-on' }, url)
  assert.equal(email.subject, 'Hotlist for Mon, 7 Dec: 2 NSE stocks')
  assert.match(email.html, /symbol=A"/)
  assert.match(email.html, /symbol=B"/)
  assert.match(email.html, /&#60;b&#62;note/)
  assert.doesNotMatch(email.html, /<b>note/)
  assert.ok(email.html.includes(url) && email.text.includes(url))
})

const trade = (symbol: string, lastClose: number, partialBooked = false) => ({ mode: 'hotlist', symbol, status: 'active', entry: 100, r: 10, lastClose, partialBooked })

test('weekly post goes out 10:00 IST Saturday, from Friday data only', () => {
  assert.equal(weeklyMorning('2026-12-11')?.toISOString(), '2026-12-12T04:30:00.000Z')
  assert.equal(weeklyMorning('2026-12-10'), null)
})

test('weekly post lists the best trades by R, with totals, within the limit', () => {
  const trades = [trade('LOW', 95), trade('TOP', 130), trade('MID', 110), trade('HALF', 120, true), ...'ABCDEFG'.split('').map((s) => trade(s, 101))]
  const post = buildWeeklyPost(trades, '2026-12-11')
  assert.ok(xLength(post) <= X_LIMIT, `${xLength(post)}: ${post}`)
  assert.match(post, /^Hotlist active trades, week ending 11 Dec: 11 open, 10 in profit/)
  const shown = [...post.matchAll(/\$([A-Z]+) /g)].map((m) => m[1])
  assert.deepEqual(shown.slice(0, 3), ['TOP', 'HALF', 'MID']) // HALF: 1 + 0.5 × 2 = +2R
  assert.match(post, /\$TOP \+3\.0R \(in at ₹100\)/)
  assert.ok(!shown.includes('LOW'))
  assert.match(post, new RegExp(`\\+${trades.length - shown.length} more`))
})
