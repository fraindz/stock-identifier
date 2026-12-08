// Run: npm run test:social
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildEmail, buildThread, candidates, nextMorning, X_LIMIT, xLength } from './social'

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

test('one header plus one post per stock, all within the limit', () => {
  const thread = buildThread([hot('A'), hot('B', 'x'.repeat(400))], '2026-12-07', { regime: 'caution' })
  assert.equal(thread.length, 3)
  assert.match(thread[0], /2 NSE stocks/)
  assert.match(thread[2], /^2\/2 \$B/)
  assert.match(thread[2], /…/)
  for (const t of thread) assert.ok(xLength(t) <= X_LIMIT, `${xLength(t)}: ${t}`)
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
