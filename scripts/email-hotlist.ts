// Emails the hotlist to everyone who signed up on the site, scheduled through Resend for 08:00 IST
// on the next trading morning (the same time as the X thread). Runs at the end of the daily market
// data workflow. Safe to run again: subscribers already scheduled for that morning are skipped.
//   RESEND_API_KEY=... EMAIL_FROM='Hotlist <hotlist@example.com>' FIREBASE_SERVICE_ACCOUNT='{...}' npx tsx scripts/email-hotlist.ts
//   npx tsx scripts/email-hotlist.ts --dry-run          print the email only (no Firebase or Resend needed)
import { readFile } from 'node:fs/promises'
import { cert, initializeApp } from 'firebase-admin/app'
import { FieldValue, getFirestore } from 'firebase-admin/firestore'
import { buildEmail, candidates, nextMorning, SITE_URL } from './social'

const dryRun = process.argv.includes('--dry-run')
const unsubscribeUrl = (id: string) => `${SITE_URL}/?unsubscribe=${id}`

const hotlist = JSON.parse(await readFile('public/hotlist.json', 'utf8'))
const tracker = JSON.parse(await readFile('public/grade-tracker.json', 'utf8'))
const stocks = candidates(hotlist.stocks, tracker.trades)
const dueAt = nextMorning(hotlist.asOf)

if (stocks.length === 0) {
  console.log(`Hotlist ${hotlist.asOf}: no candidates, no email`)
  process.exit(0)
}
if (dryRun) {
  const email = buildEmail(stocks, hotlist.asOf, hotlist.regime, unsubscribeUrl('<id>'))
  console.log(`Would schedule for ${dueAt.toISOString()}\nSubject: ${email.subject}\n\n${email.text}\n\n--- HTML ---\n${email.html}`)
  process.exit(0)
}
if (dueAt.getTime() < Date.now()) {
  console.log(`Hotlist ${hotlist.asOf}: its send time ${dueAt.toISOString()} has passed, skipping`)
  process.exit(0)
}

const key = process.env.RESEND_API_KEY
const from = process.env.EMAIL_FROM
const account = process.env.FIREBASE_SERVICE_ACCOUNT
if (!key || !from || !account) throw new Error('RESEND_API_KEY, EMAIL_FROM and FIREBASE_SERVICE_ACCOUNT must all be set')

const db = getFirestore(initializeApp({ credential: cert(JSON.parse(account)) }))
// One log document per morning: the 16:35 run, its 16:50 retry and Saturday's weekly run all reach
// this point for the same morning, and must not email anyone twice.
const log = db.collection('emailRuns').doc(hotlist.asOf)
const alreadySent = new Set<string>(((await log.get()).data()?.sent as string[] | undefined) ?? [])

// Someone may sign up more than once. Keep their first sign-up and delete the rest, so the single
// unsubscribe link in their emails really stops them.
const subscribers = new Map<string, string>()
for (const d of (await db.collection('emailSubscribers').orderBy('createdAt').get()).docs) {
  const email = String(d.get('email')).toLowerCase()
  if (subscribers.has(email)) await d.ref.delete()
  else subscribers.set(email, d.id)
}

let sent = 0
let failed = 0
for (const [to, id] of subscribers) {
  if (alreadySent.has(id)) continue
  const email = buildEmail(stocks, hotlist.asOf, hotlist.regime, unsubscribeUrl(id))
  const body = JSON.stringify({
    from,
    to: [to],
    subject: email.subject,
    html: email.html,
    text: email.text,
    scheduled_at: dueAt.toISOString(),
    headers: { 'List-Unsubscribe': `<${unsubscribeUrl(id)}>` },
    // The sending subdomain has no mailbox: replies go to EMAIL_REPLY_TO when it is set.
    ...(process.env.EMAIL_REPLY_TO ? { reply_to: process.env.EMAIL_REPLY_TO } : {}),
  })
  // Resend allows a few requests a second: pace the sends and retry when rate limited.
  let res: Response | undefined
  for (let attempt = 0; attempt < 4; attempt++) {
    await new Promise((r) => setTimeout(r, attempt === 0 ? 600 : 2000 * attempt))
    res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'Idempotency-Key': `hotlist-${hotlist.asOf}-${id}` },
      body,
    })
    if (res.status !== 429) break
  }
  if (!res?.ok) {
    failed++
    console.error(`Resend refused the email for subscriber ${id}: ${res?.status} ${await res?.text()}`)
    continue
  }
  await log.set({ sent: FieldValue.arrayUnion(id) }, { merge: true })
  sent++
}

console.log(
  `Hotlist ${hotlist.asOf}: ${sent} emails scheduled for ${dueAt.toISOString()}` +
    ` (${alreadySent.size} already scheduled, ${subscribers.size} subscribers${failed ? `, ${failed} failed` : ''})`,
)
if (failed) process.exit(1)
