// Schedules a post on the connected X channel through Buffer's GraphQL API, at most once per IST
// day for a given kind of post: it skips when a post starting with the same prefix is already
// scheduled (or sent) for any time that IST day, so workflow retries don't post twice.
const API = 'https://api.buffer.com'
const IST_MS = 5.5 * 3600_000

async function gql<T>(key: string, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(API, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  })
  const body = (await res.json().catch(() => null)) as { data?: T; errors?: { message: string }[] } | null
  if (!res.ok || !body?.data || body.errors?.length) throw new Error(`Buffer API ${res.status}: ${JSON.stringify(body?.errors ?? body)}`)
  return body.data
}

export async function scheduleOncePerDay(text: string, dueAt: Date, prefix: string, label: string): Promise<void> {
  const key = process.env.BUFFER_API_KEY
  if (!key) throw new Error('BUFFER_API_KEY is not set')

  const { account } = await gql<{ account: { organizations: { id: string }[] } }>(key, '{ account { organizations { id } } }')
  type Channel = { id: string; organizationId: string; service: string; name: string; isDisconnected: boolean }
  const channels: Channel[] = []
  for (const { id } of account.organizations) {
    const data = await gql<{ channels: Omit<Channel, 'organizationId'>[] }>(
      key,
      'query ($org: OrganizationId!) { channels(input: { organizationId: $org }) { id service name isDisconnected } }',
      { org: id },
    )
    channels.push(...data.channels.map((c) => ({ ...c, organizationId: id })))
  }
  const wanted = process.env.BUFFER_CHANNEL_ID
  const channel = channels.find((c) => (wanted ? c.id === wanted : c.service === 'twitter' && !c.isDisconnected))
  if (!channel) throw new Error(`No connected X channel in Buffer (found: ${channels.map((c) => `${c.service}:${c.name}`).join(', ') || 'none'})`)

  // Look across the whole IST day of dueAt, not just its exact time, so the cap holds even if the time moves.
  const dayStart = Math.floor((dueAt.getTime() + IST_MS) / 86_400_000) * 86_400_000 - IST_MS
  const window = { start: new Date(dayStart).toISOString(), end: new Date(dayStart + 86_400_000 - 1).toISOString() }
  const existing = await gql<{ posts: { edges: { node: { id: string; status: string; text: string | null } }[] } }>(
    key,
    `query ($org: OrganizationId!, $channel: ChannelId!, $start: DateTime, $end: DateTime) {
      posts(first: 50, input: { organizationId: $org, filter: { channelIds: [$channel], dueAt: { start: $start, end: $end } } }) {
        edges { node { id status text } }
      }
    }`,
    { org: channel.organizationId, channel: channel.id, ...window },
  )
  const already = existing.posts.edges.find(({ node }) => node.text?.startsWith(prefix))
  if (already) {
    const { id, status } = already.node
    console.log(`${label}: already in Buffer for that day (post ${id}, ${status}), skipping`)
    return
  }

  const result = await gql<{ createPost: { post?: { id: string; status: string }; message?: string } }>(
    key,
    `mutation ($input: CreatePostInput!) {
      createPost(input: $input) {
        ... on PostActionSuccess { post { id status } }
        ... on MutationError { message }
      }
    }`,
    {
      input: {
        channelId: channel.id,
        text,
        schedulingType: 'automatic',
        mode: 'customScheduled',
        dueAt: dueAt.toISOString(),
        assets: [],
        needsApproval: false,
      },
    },
  )
  if (!result.createPost.post) throw new Error(`Buffer refused the post: ${result.createPost.message}`)
  console.log(`${label}: scheduled on @${channel.name} for ${dueAt.toISOString()} (post ${result.createPost.post.id})`)
}
