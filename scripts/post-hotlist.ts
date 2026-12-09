// Schedules one X post with the top hotlist names through Buffer, for 08:00 IST on the next
// trading morning. Runs at the end of the daily market data workflow. At most one a day: it
// skips when a hotlist post is already scheduled (or sent) for any time that IST day.
//   BUFFER_API_KEY=... npx tsx scripts/post-hotlist.ts            schedule it
//   npx tsx scripts/post-hotlist.ts --dry-run                     print the post only
import { readFile } from 'node:fs/promises'
import { buildPost, candidates, nextMorning, POST_PREFIX, X_LIMIT, xLength } from './social'

const API = 'https://api.buffer.com'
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

const key = process.env.BUFFER_API_KEY
if (!key) throw new Error('BUFFER_API_KEY is not set')

async function gql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(API, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  })
  const body = (await res.json().catch(() => null)) as { data?: T; errors?: { message: string }[] } | null
  if (!res.ok || !body?.data || body.errors?.length) throw new Error(`Buffer API ${res.status}: ${JSON.stringify(body?.errors ?? body)}`)
  return body.data
}

const { account } = await gql<{ account: { organizations: { id: string }[] } }>('{ account { organizations { id } } }')
type Channel = { id: string; organizationId: string; service: string; name: string; isDisconnected: boolean }
const channels: Channel[] = []
for (const { id } of account.organizations) {
  const data = await gql<{ channels: Omit<Channel, 'organizationId'>[] }>(
    'query ($org: OrganizationId!) { channels(input: { organizationId: $org }) { id service name isDisconnected } }',
    { org: id },
  )
  channels.push(...data.channels.map((c) => ({ ...c, organizationId: id })))
}
const wanted = process.env.BUFFER_CHANNEL_ID
const channel = channels.find((c) => (wanted ? c.id === wanted : c.service === 'twitter' && !c.isDisconnected))
if (!channel) throw new Error(`No connected X channel in Buffer (found: ${channels.map((c) => `${c.service}:${c.name}`).join(', ') || 'none'})`)

// The 16:35 run and its 16:50 retry (and Saturday's weekly run) all reach this point for the same
// morning. Look across that whole IST day, not just 08:00, so the cap holds even if the time moves.
const IST_MS = 5.5 * 3600_000
const dayStart = Math.floor((dueAt.getTime() + IST_MS) / 86_400_000) * 86_400_000 - IST_MS
const window = { start: new Date(dayStart).toISOString(), end: new Date(dayStart + 86_400_000 - 1).toISOString() }
const existing = await gql<{ posts: { edges: { node: { id: string; status: string; text: string | null } }[] } }>(
  `query ($org: OrganizationId!, $channel: ChannelId!, $start: DateTime, $end: DateTime) {
    posts(first: 50, input: { organizationId: $org, filter: { channelIds: [$channel], dueAt: { start: $start, end: $end } } }) {
      edges { node { id status text } }
    }
  }`,
  { org: channel.organizationId, channel: channel.id, ...window },
)
const already = existing.posts.edges.find(({ node }) => node.text?.startsWith(POST_PREFIX))
if (already) {
  const { id, status } = already.node
  console.log(`Hotlist ${hotlist.asOf}: a hotlist post is already in Buffer for that day (post ${id}, ${status}), skipping`)
  process.exit(0)
}

const result = await gql<{ createPost: { post?: { id: string; status: string }; message?: string } }>(
  `mutation ($input: CreatePostInput!) {
    createPost(input: $input) {
      ... on PostActionSuccess { post { id status } }
      ... on MutationError { message }
    }
  }`,
  {
    input: {
      channelId: channel.id,
      text: post,
      schedulingType: 'automatic',
      mode: 'customScheduled',
      dueAt: dueAt.toISOString(),
      assets: [],
      needsApproval: false,
    },
  },
)
if (!result.createPost.post) throw new Error(`Buffer refused the post: ${result.createPost.message}`)
console.log(`Hotlist ${hotlist.asOf}: post scheduled on @${channel.name} for ${dueAt.toISOString()} (post ${result.createPost.post.id})`)
