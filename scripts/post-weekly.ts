// Schedules the weekly X post of the open hotlist trades through Buffer, for 10:00 IST Saturday.
// Runs at the end of the market data workflow; only Friday's data makes a post, and it skips when
// one is already in Buffer for that Saturday (the Friday run and Saturday's weekly run both try).
//   BUFFER_API_KEY=... npx tsx scripts/post-weekly.ts            schedule it
//   npx tsx scripts/post-weekly.ts --dry-run [--any-day]         print the post only
import { readFile } from 'node:fs/promises'
import { scheduleOncePerDay } from './buffer'
import { activeTrades, buildWeeklyPost, WEEKLY_PREFIX, weeklyMorning, X_LIMIT, xLength } from './social'

const dryRun = process.argv.includes('--dry-run')
const anyDay = process.argv.includes('--any-day')

const tracker = JSON.parse(await readFile('public/grade-tracker.json', 'utf8'))
const { asOf } = JSON.parse(await readFile('public/hotlist.json', 'utf8'))
const trades = activeTrades(tracker.trades)
const dueAt = weeklyMorning(asOf)

if (!dueAt && !anyDay) {
  console.log(`Weekly post ${asOf}: not Friday's data, nothing to post`)
  process.exit(0)
}
if (trades.length === 0) {
  console.log(`Weekly post ${asOf}: no active trades, nothing to post`)
  process.exit(0)
}
const post = buildWeeklyPost(trades, asOf)
if (xLength(post) > X_LIMIT) throw new Error(`Post over ${X_LIMIT} characters:\n${post}`)

if (dryRun) {
  console.log(`Would schedule for ${dueAt?.toISOString() ?? '(not a Friday)'}:\n\n${post}\n[${xLength(post)} chars]`)
  process.exit(0)
}
if (!dueAt) throw new Error('--any-day is for --dry-run only')
if (dueAt.getTime() < Date.now()) {
  console.log(`Weekly post ${asOf}: its post time ${dueAt.toISOString()} has passed, skipping`)
  process.exit(0)
}

await scheduleOncePerDay(post, dueAt, WEEKLY_PREFIX, `Weekly post ${asOf}`)
