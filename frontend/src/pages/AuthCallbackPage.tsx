import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { LoadingBlock } from '../components/ui/Spinner'
import { errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'

/**
 * Google sign-in lands here as /auth/callback#token=... The token is in the URL
 * fragment, which is never sent to any server. Store it and go to the dashboard.
 */
export function AuthCallbackPage() {
  const { loginWithToken } = useAuth()
  const navigate = useNavigate()
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return // StrictMode runs effects twice in development
    started.current = true
    const token = new URLSearchParams(window.location.hash.slice(1)).get('token')
    window.history.replaceState(null, '', window.location.pathname) // drop the token from the address bar
    if (!token) {
      navigate('/login?error=' + encodeURIComponent('Sign-in did not return a token'), { replace: true })
      return
    }
    loginWithToken(token)
      .then(() => navigate('/scheduled', { replace: true }))
      .catch((err) => navigate('/login?error=' + encodeURIComponent(errorMessage(err)), { replace: true }))
  }, [loginWithToken, navigate])

  return <LoadingBlock label="Signing you in..." />
}
