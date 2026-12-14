// Schedules one X post with the top hotlist names through Buffer, for 08:00 IST on the next
// trading morning. Runs at the end of the daily market data workflow. At most one a day: it
// skips when a hotlist post is already scheduled (or sent) for any time that IST day.
//   BUFFER_API_KEY=... npx tsx scripts/post-hotlist.ts            schedule it
//   npx tsx scripts/post-hotlist.ts --dry-run                     print the post only
import { readFile } from 'node:fs/promises'
import { scheduleOncePerDay } from './buffer'
import { buildPost, candidates, nextMorning, POST_PREFIX, X_LIMIT, xLength } from './social'

const dryRun = process.argv.includes('--dry-run')

const hotlist = JSON.parse(await readFile('public/hotlist.json', 'utf8'))
const tracker = JSON.parse(await readFile('public/grade-tracker.json', 'utf8'))
const stocks = candidates(hotlist.stocks, tracker.trades)
const dueAt = nextMorning(hotlist.asOf)

if (stocks.length === 0) {
  console.log(`Hotlist ${hotlist.asOf}: no candidates, nothing to post`)
  process.exit(0)
}
const post = buildPost(stocks, hotlist.asOf, hotlist.regime)
if (xLength(post) > X_LIMIT) throw new Error(`Post over ${X_LIMIT} characters:\n${post}`)

if (dryRun) {
  console.log(`Would schedule for ${dueAt.toISOString()}:\n\n${post}\n[${xLength(post)} chars]`)
  process.exit(0)
}
if (dueAt.getTime() < Date.now()) {
  console.log(`Hotlist ${hotlist.asOf}: its post time ${dueAt.toISOString()} has passed, skipping`)
  process.exit(0)
}

await scheduleOncePerDay(post, dueAt, POST_PREFIX, `Hotlist ${hotlist.asOf}`)
