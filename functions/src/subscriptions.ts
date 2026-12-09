// Shared by the `api` Cloud Function (sign-up, confirm, unsubscribe) and scripts/email-hotlist.ts
// (the daily send). No Firebase imports here, so the daily script can use it without the functions
// package's dependencies.
import { randomUUID } from 'node:crypto'

export const COLLECTION = 'emailSubscribers'
export const SITE_URL = 'https://stock-identifier.web.app'
export const DEFAULT_FROM = 'Hotlist Stocks <hotlist@stockmail.lanatussystems.com>'
export const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
// A subscriber's document id is a random 32-character token that only they receive, in their
// emails. Knowing it is what lets someone confirm or unsubscribe that address.
export const ID_PATTERN = /^[0-9a-f]{32}$/
export const newId = () => randomUUID().replaceAll('-', '')

// Links in emails open a page on the site, which then POSTs to the API. A GET never changes
// anything, so mail scanners that open every link can't confirm or unsubscribe anyone.
export const confirmUrl = (id: string) => `${SITE_URL}/?confirm=${id}`
export const unsubscribeUrl = (id: string) => `${SITE_URL}/?unsubscribe=${id}`

// RFC 8058 one-click unsubscribe, which Gmail and Yahoo expect from bulk senders: the mail client
// POSTs `List-Unsubscribe=One-Click` to this URL, with no page and no further click.
export const unsubscribeHeaders = (id: string) => ({
  'List-Unsubscribe': `<${SITE_URL}/api/unsubscribe?id=${id}>`,
  'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
})

export function buildConfirmEmail(id: string) {
  const url = confirmUrl(id)
  const subject = 'Confirm your Hotlist Stocks email'
  const text = [
    'Someone, hopefully you, asked to get the daily hotlist of NSE stocks at this address.',
    '',
    `Confirm here: ${url}`,
    '',
    'If it was not you, ignore this email: nothing more will be sent.',
    'Tip: add this address to your contacts so the daily email lands in your inbox.',
  ].join('\n')
  const html = `<!DOCTYPE html>
<html><body style="margin:0;padding:24px;background:#f9fafb;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#111827">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:8px;padding:24px">
<h1 style="margin:0 0 12px;font-size:20px">${subject}</h1>
<p style="margin:0 0 20px;font-size:14px;color:#374151">Someone, hopefully you, asked to get the daily hotlist of NSE stocks at this address, every trading day at 08:00 IST.</p>
<p style="margin:0 0 20px"><a href="${url}" style="display:inline-block;padding:10px 18px;background:#2563eb;color:#ffffff;border-radius:6px;text-decoration:none;font-weight:600;font-size:14px">Confirm my email</a></p>
<p style="margin:0;color:#6b7280;font-size:12px">If it was not you, ignore this email: nothing more will be sent.<br>
Tip: add this address to your contacts so the daily email lands in your inbox.</p>
</div>
</body></html>`
  return { subject, text, html }
}

// Sends through Resend, retrying when rate limited (it allows a few requests a second).
export async function sendEmail(apiKey: string, email: Record<string, unknown>, idempotencyKey?: string): Promise<Response> {
  let res: Response | undefined
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 2000 * attempt))
    res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      body: JSON.stringify(email),
    })
    if (res.status !== 429) break
  }
  return res!
}
