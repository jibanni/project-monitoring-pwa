import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import LogoutConfirmationDialog from '../components/LogoutConfirmationDialog'

export default function PendingApproval() {
  const navigate = useNavigate()
  const { profile, signOut } = useAuth()
  const logoutDialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    if (profile?.approved === true) {
      navigate('/', { replace: true })
    }
  }, [profile, navigate])

  async function handleLogout() {
    await signOut()
    navigate('/login')
  }

  return (
    <div style={{ padding: '2rem' }}>
      <h1>Pending Approval</h1>

      <p>Your account has not yet been approved.</p>

      <p>
        <strong>Name:</strong> {profile?.full_name}
      </p>

      <p>
        <strong>Email:</strong> {profile?.email}
      </p>

      <p>
        <strong>Role:</strong> {String(profile?.role)}
      </p>

      <p>
        <strong>Approved:</strong> {String(profile?.approved)}
      </p>

      <button type="button" onClick={() => logoutDialogRef.current?.showModal()}>Logout</button>
      <LogoutConfirmationDialog dialogRef={logoutDialogRef} onConfirm={handleLogout} />
    </div>
  )
}