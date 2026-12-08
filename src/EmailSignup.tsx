import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore'
import { useEffect, useRef, useState } from 'react'
import { db } from './history'

const COLLECTION = 'emailSubscribers'
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

// A random 32-character id: it is the subscriber's unsubscribe token, so it must not be guessable.
const newId = () => crypto.randomUUID().replaceAll('-', '')

type Status = { kind: 'idle' } | { kind: 'saving' } | { kind: 'done' } | { kind: 'error'; message: string }

// "Remind on email" button for the follow bar: signs a visitor up for the daily hotlist email.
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
      await setDoc(doc(db, COLLECTION, newId()), { email: value, createdAt: serverTimestamp() })
      setStatus({ kind: 'done' })
      setEmail('')
    } catch {
      setStatus({ kind: 'error', message: 'Could not sign you up. Please try again.' })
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
            <p>You're in. The hotlist will reach your inbox at 08:00 IST every trading day.</p>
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

// The unsubscribe link in each email opens the site with ?unsubscribe=<id>.
export function UnsubscribeNotice() {
  const [id] = useState(() => new URLSearchParams(window.location.search).get('unsubscribe'))
  const [message, setMessage] = useState<string | null>(id ? 'Unsubscribing…' : null)

  useEffect(() => {
    if (!id) return
    deleteDoc(doc(db, COLLECTION, id))
      .then(() => setMessage("You're unsubscribed from the daily hotlist email."))
      .catch(() => setMessage('Could not unsubscribe you. Please try the link again.'))
      .finally(() => window.history.replaceState(null, '', window.location.pathname + window.location.hash))
  }, [id])

  return message && <p className="notice">{message}</p>
}
