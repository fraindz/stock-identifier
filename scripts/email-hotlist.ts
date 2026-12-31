// Emails the hotlist to everyone who signed up on the site and confirmed their address, scheduled through Resend for 08:00 IST
// on the next trading morning (the same time as the X thread). Runs at the end of the daily market
// data workflow. Safe to run again: subscribers already scheduled for that morning are skipped.
// Sign-ups, confirmation and unsubscribing are handled by the `api` Cloud Function (functions/).
//   RESEND_API_KEY=... EMAIL_FROM='Hotlist Stocks <hotlist@example.com>' FIREBASE_SERVICE_ACCOUNT='{...}' npx tsx scripts/email-hotlist.ts
//   npx tsx scripts/email-hotlist.ts --dry-run          print the email only (no Firebase or Resend needed)
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { cert, initializeApp } from 'firebase-admin/app'
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore'
import {
  buildConfirmEmail,
  COLLECTION,
  sendEmail,
  unsubscribeHeaders,
  unsubscribeUrl,
} from '../functions/src/subscriptions'
import { buildEmail, candidates, nextMorning } from './social'

const dryRun = process.argv.includes('--dry-run')
// A sign-up nobody confirmed within a week is dropped.
const PENDING_FOR_MS = 7 * 24 * 60 * 60 * 1000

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

// Someone may have signed up more than once (before sign-ups went through the API, which reuses
// one document per address). Keep their first sign-up and delete the rest, so the single
// unsubscribe link in their emails really stops them.
const subscribers = new Map<string, string>()
const seen = new Set<string>()
let confirmationsSent = 0
let expired = 0
for (const d of (await db.collection(COLLECTION).orderBy('createdAt').get()).docs) {
  const email = String(d.get('email')).toLowerCase()
  if (seen.has(email)) {
    await d.ref.delete()
    continue
  }
  seen.add(email)
  if (d.get('confirmedAt')) {
    subscribers.set(email, d.id)
    continue
  }
  const confirmSentAt = d.get('confirmSentAt') as Timestamp | undefined
  if (!confirmSentAt) {
    // Signed up before confirmation existed: ask them once, and send them nothing else until
    // they confirm.
    const res = await sendEmail(key, { from, to: [email], ...buildConfirmEmail(d.id) }, `confirm-${d.id}`)
    if (res.ok) {
      await d.ref.update({ confirmSentAt: FieldValue.serverTimestamp() })
      confirmationsSent++
    } else console.error(`Resend refused the confirmation email for subscriber ${d.id}: ${res.status} ${await res.text()}`)
  } else if (confirmSentAt.toMillis() < Date.now() - PENDING_FOR_MS) {
    await d.ref.delete()
    expired++
  }
}

let sent = 0
let failed = 0
for (const [to, id] of subscribers) {
  if (alreadySent.has(id)) continue
  const email = buildEmail(stocks, hotlist.asOf, hotlist.regime, unsubscribeUrl(id))
  await new Promise((r) => setTimeout(r, 600))
  const res = await sendEmail(
    key,
    {
      from,
      to: [to],
      subject: email.subject,
      html: email.html,
      text: email.text,
      scheduled_at: dueAt.toISOString(),
      headers: unsubscribeHeaders(id),
      // The sending subdomain has no mailbox: replies go to EMAIL_REPLY_TO when it is set.
      ...(process.env.EMAIL_REPLY_TO ? { reply_to: process.env.EMAIL_REPLY_TO } : {}),
    },
    // Keyed on the content too, so a corrected hotlist for the same date isn't refused by Resend as
    // a reused key (keys live 24h); identical retries still dedupe.
    `hotlist-${hotlist.asOf}-${id}-${createHash('sha256').update(email.subject + email.text).digest('hex').slice(0, 12)}`,
  )
  if (!res.ok) {
    failed++
    console.error(`Resend refused the email for subscriber ${id}: ${res.status} ${await res.text()}`)
    continue
  }
  await log.set({ sent: FieldValue.arrayUnion(id) }, { merge: true })
  sent++
}

console.log(
  `Hotlist ${hotlist.asOf}: ${sent} emails scheduled for ${dueAt.toISOString()}` +
    ` (${alreadySent.size} already scheduled, ${subscribers.size} confirmed subscribers${failed ? `, ${failed} failed` : ''})` +
    `; ${confirmationsSent} confirmation emails sent to earlier sign-ups, ${expired} unconfirmed sign-ups dropped`,
)
if (failed) process.exit(1)
