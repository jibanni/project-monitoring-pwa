import { useId, useRef, useState, type RefObject } from 'react'
import '../styles/logoutConfirmation.css'

type Props = {
  dialogRef: RefObject<HTMLDialogElement | null>
  onConfirm: () => Promise<void>
}

export default function LogoutConfirmationDialog({ dialogRef, onConfirm }: Props) {
  const titleId = useId()
  const descriptionId = useId()
  const busy = useRef(false)
  const [signingOut, setSigningOut] = useState(false)
  const [error, setError] = useState('')

  async function confirmLogout() {
    if (busy.current) return
    busy.current = true
    setSigningOut(true)
    setError('')
    try {
      await onConfirm()
      dialogRef.current?.close()
    } catch {
      setError('Unable to log out. Please try again.')
    } finally {
      busy.current = false
      setSigningOut(false)
    }
  }

  return <dialog
    className="pms10-logout-confirmation"
    ref={dialogRef}
    role="alertdialog"
    aria-labelledby={titleId}
    aria-describedby={descriptionId}
    onCancel={event => { if (busy.current) event.preventDefault() }}
    onClose={() => setError('')}
  >
    <div className="pms10-logout-confirmation-icon" aria-hidden="true">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 17l5-5-5-5m5 5H3m11-9h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5"/>
      </svg>
    </div>
    <h2 id={titleId}>Are you sure you want to log out?</h2>
    <p id={descriptionId}>You'll need to sign in again to access PMS10.</p>
    {error && <p className="pms10-logout-error" role="alert">{error}</p>}
    <div className="pms10-logout-confirmation-actions">
      <button type="button" autoFocus disabled={signingOut} onClick={() => dialogRef.current?.close()}>Cancel</button>
      <button type="button" className="pms10-logout-confirm" disabled={signingOut} onClick={() => void confirmLogout()}>
        {signingOut ? 'Logging out…' : 'Log out'}
      </button>
    </div>
  </dialog>
}
