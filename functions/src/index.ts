// The site's email API, served at /api/* through a Firebase Hosting rewrite:
//   POST /api/subscribe    {email}  saves the address as pending and sends a confirmation email
//   POST /api/confirm      {id}     confirms it; only confirmed addresses get the daily hotlist
//   POST /api/unsubscribe  ?id=     deletes it; also the RFC 8058 one-click target in each email
//   GET  /api/unsubscribe  ?id=     mail clients that open the header link get the site's page
// Deploy: npm run deploy:functions (from the repository root). RESEND_API_KEY is a Secret Manager
// secret: npx firebase-tools functions:secrets:set RESEND_API_KEY
import { initializeApp } from 'firebase-admin/app'
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore'
import { logger } from 'firebase-functions'
import { onRequest } from 'firebase-functions/https'
import { defineSecret } from 'firebase-functions/params'
import {
  buildConfirmEmail,
  COLLECTION,
  DEFAULT_FROM,
  EMAIL_PATTERN,
  ID_PATTERN,
  newId,
  sendEmail,
  unsubscribeUrl,
} from './subscriptions.js'

const RESEND_API_KEY = defineSecret('RESEND_API_KEY')
// One confirmation email per address a day, however often someone submits it, so the form can't be
// used to flood someone's inbox. And a cap across all addresses, so it can't be used to send mass
// mail from our domain and ruin its reputation.
const RESEND_CONFIRM_AFTER_MS = 24 * 60 * 60 * 1000
const MAX_CONFIRMATIONS_PER_HOUR = 50

initializeApp()
const db = getFirestore()
const subscribers = db.collection(COLLECTION)

export const api = onRequest(
  { region: 'asia-south1', secrets: [RESEND_API_KEY], maxInstances: 2, invoker: 'public' },
  async (req, res) => {
    res.set('Cache-Control', 'no-store')
    const route = req.path.replace(/^\/api(?=\/)/, '')
    const id = String(req.query.id ?? req.body?.id ?? '')

    if (route === '/unsubscribe' && req.method === 'GET') {
      res.redirect(303, ID_PATTERN.test(id) ? unsubscribeUrl(id) : '/')
      return
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' })
      return
    }

    if (route === '/subscribe') {
      const email = String(req.body?.email ?? '').trim().toLowerCase()
      if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
        res.status(400).json({ error: 'Enter a valid email address.' })
        return
      }
      // The answer is the same whether or not the address is already subscribed, so the form
      // doesn't reveal who is on the list.
      const existing = (await subscribers.where('email', '==', email).get()).docs
      const recentlySent = (d: (typeof existing)[number]) =>
        ((d.get('confirmSentAt') as Timestamp | undefined)?.toMillis() ?? 0) > Date.now() - RESEND_CONFIRM_AFTER_MS
      if (existing.some((d) => d.get('confirmedAt') || recentlySent(d))) {
        res.json({ ok: true })
        return
      }
      const lastHour = Timestamp.fromMillis(Date.now() - 60 * 60 * 1000)
      if ((await subscribers.where('confirmSentAt', '>', lastHour).count().get()).data().count >= MAX_CONFIRMATIONS_PER_HOUR) {
        logger.warn('Confirmation emails over the hourly cap; refusing sign-ups')
        res.status(429).json({ error: 'Too many sign-ups right now. Please try again in an hour.' })
        return
      }
      const ref = existing[0]?.ref ?? subscribers.doc(newId())
      const sent = await sendEmail(RESEND_API_KEY.value(), {
        from: process.env.EMAIL_FROM || DEFAULT_FROM,
        to: [email],
        ...buildConfirmEmail(ref.id),
      })
      if (!sent.ok) {
        logger.error(`Resend refused the confirmation email for ${ref.id}: ${sent.status} ${await sent.text()}`)
        res.status(502).json({ error: 'Could not send the confirmation email. Please try again.' })
        return
      }
      await ref.set(
        { email, confirmSentAt: FieldValue.serverTimestamp(), ...(existing[0] ? {} : { createdAt: FieldValue.serverTimestamp() }) },
        { merge: true },
      )
      res.json({ ok: true })
      return
    }

    if (!ID_PATTERN.test(id)) {
      res.status(400).json({ error: 'This link is not valid.' })
      return
    }

    if (route === '/confirm') {
      const ref = subscribers.doc(id)
      const confirmed = await db.runTransaction(async (t) => {
        const doc = await t.get(ref)
        if (!doc.exists) return false
        if (!doc.get('confirmedAt')) t.update(ref, { confirmedAt: FieldValue.serverTimestamp() })
        return true
      })
      if (confirmed) res.json({ ok: true })
      else res.status(404).json({ error: 'This link has expired. Please sign up again.' })
      return
    }

    if (route === '/unsubscribe') {
      await subscribers.doc(id).delete()
      res.json({ ok: true })
      return
    }

    res.status(404).json({ error: 'Not found' })
  },
)
