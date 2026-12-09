import { useEffect, useRef, useState } from 'react'

// Sign-up, confirmation and unsubscribing all go through the `api` Cloud Function (functions/),
// served on this site at /api/*. The browser has no access to the subscriber list itself.
async function callApi(route: 'subscribe' | 'confirm' | 'unsubscribe', body: Record<string, string>) {
  const res = await fetch(`/api/${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (res.ok) return
  const error = await res
    .json()
    .then((j: { error?: string }) => j.error)
    .catch(() => undefined)
  throw new Error(error ?? 'Something went wrong. Please try again.')
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

type Status = { kind: 'idle' } | { kind: 'saving' } | { kind: 'done' } | { kind: 'error'; message: string }

// "Remind on email" button for the follow bar: signs a visitor up for the daily hotlist email.
// They get it only after confirming their address from the email this sends.
export function EmailSignup() {
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const boxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !boxRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const value = email.trim().toLowerCase()
    if (!EMAIL.test(value)) {
      setStatus({ kind: 'error', message: 'Enter a valid email address.' })
      return
    }
    setStatus({ kind: 'saving' })
    try {
      await callApi('subscribe', { email: value })
      setStatus({ kind: 'done' })
      setEmail('')
    } catch (err) {
      setStatus({ kind: 'error', message: (err as Error).message })
    }
  }

  return (
    <div className="email-signup" ref={boxRef}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        Remind on email
      </button>
      {open && (
        <form className="email-popover" onSubmit={submit}>
          {status.kind === 'done' ? (
            <p>
              Almost there. Open the email we just sent and confirm your address. If you don't see it in a minute, check
              your spam folder.
            </p>
          ) : (
            <>
              <label htmlFor="email-signup-input">Get the hotlist stocks by email at 08:00 IST every trading day.</label>
              <div className="email-row">
                <input
                  id="email-signup-input"
                  type="email"
                  required
                  autoFocus
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
                <button type="submit" disabled={status.kind === 'saving'}>
                  {status.kind === 'saving' ? 'Saving…' : 'Subscribe'}
                </button>
              </div>
              {status.kind === 'error' && <p className="down">{status.message}</p>}
              <p className="muted">Unsubscribe any time from the link in each email.</p>
            </>
          )}
        </form>
      )}
    </div>
  )
}

// The links in the emails open the site with ?confirm=<id> or ?unsubscribe=<id>. The page makes the
// change with a POST, so mail scanners that open every link don't confirm or unsubscribe anyone.
export function SubscriptionNotice() {
  const [request] = useState(() => {
    const params = new URLSearchParams(window.location.search)
    for (const action of ['confirm', 'unsubscribe'] as const) {
      const id = params.get(action)
      if (id) return { action, id }
    }
    return null
  })
  const [message, setMessage] = useState<string | null>(
    request && (request.action === 'confirm' ? 'Confirming your email…' : 'Unsubscribing…'),
  )

  useEffect(() => {
    if (!request) return
    callApi(request.action, { id: request.id })
      .then(() =>
        setMessage(
          request.action === 'confirm'
            ? "You're subscribed. The hotlist will reach your inbox at 08:00 IST every trading day."
            : "You're unsubscribed from the daily hotlist email.",
        ),
      )
      .catch((err: Error) => setMessage(err.message))
      .finally(() => window.history.replaceState(null, '', window.location.pathname + window.location.hash))
  }, [request])

  return message && <p className="notice">{message}</p>
}
