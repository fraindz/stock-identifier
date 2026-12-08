// Schedules the hotlist as an X thread through Buffer, for 08:00 IST on the next trading morning.
// Runs at the end of the daily market data workflow. Safe to run again: it skips when a post is
// already scheduled (or sent) for that morning.
//   BUFFER_API_KEY=... npx tsx scripts/post-hotlist.ts            schedule it
//   npx tsx scripts/post-hotlist.ts --dry-run                     print the thread only
import { readFile } from 'node:fs/promises'
import { buildThread, candidates, nextMorning, X_LIMIT, xLength } from './social'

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
const thread = buildThread(stocks, hotlist.asOf, hotlist.regime)
const tooLong = thread.filter((t) => xLength(t) > X_LIMIT)
if (tooLong.length) throw new Error(`Post over ${X_LIMIT} characters:\n${tooLong.join('\n---\n')}`)

if (dryRun) {
  console.log(`Would schedule for ${dueAt.toISOString()}:\n`)
  for (const t of thread) console.log(`${t}\n[${xLength(t)} chars]\n---`)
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

// The 16:35 run and its 16:50 retry (and Saturday's weekly run) all reach this point for the same morning.
const window = { start: new Date(dueAt.getTime() - 60_000).toISOString(), end: new Date(dueAt.getTime() + 60_000).toISOString() }
const existing = await gql<{ posts: { edges: { node: { id: string; status: string } }[] } }>(
  `query ($org: OrganizationId!, $channel: ChannelId!, $start: DateTime, $end: DateTime) {
    posts(first: 5, input: { organizationId: $org, filter: { channelIds: [$channel], dueAt: { start: $start, end: $end } } }) {
      edges { node { id status } }
    }
  }`,
  { org: channel.organizationId, channel: channel.id, ...window },
)
if (existing.posts.edges.length) {
  const { id, status } = existing.posts.edges[0].node
  console.log(`Hotlist ${hotlist.asOf}: already in Buffer for ${dueAt.toISOString()} (post ${id}, ${status}), skipping`)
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
      text: thread[0],
      schedulingType: 'automatic',
      mode: 'customScheduled',
      dueAt: dueAt.toISOString(),
      assets: [],
      needsApproval: false,
      metadata: { twitter: { thread: thread.map((text) => ({ text })) } },
    },
  },
)
if (!result.createPost.post) throw new Error(`Buffer refused the post: ${result.createPost.message}`)
console.log(`Hotlist ${hotlist.asOf}: ${thread.length}-post thread scheduled on @${channel.name} for ${dueAt.toISOString()} (post ${result.createPost.post.id})`)
