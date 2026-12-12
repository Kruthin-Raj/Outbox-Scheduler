import { useEffect, useState, type SubmitEvent } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { Button } from '../components/ui/Button'
import { TextField } from '../components/ui/TextField'
import { API_BASE, api, ApiError, errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
import type { ServerConfig } from '../lib/types'

export function LoginPage() {
  const { user, login, register } = useAuth()
  const [params] = useSearchParams()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(params.get('error'))
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [submitting, setSubmitting] = useState(false)
  const [config, setConfig] = useState<ServerConfig | null>(null)

  useEffect(() => {
    api<ServerConfig>('/auth/config')
      .then(setConfig)
      .catch(() => setConfig({ google: false, slack: false }))
  }, [])

  if (user) return <Navigate to="/scheduled" replace />

  const onSubmit = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault()
    setError(null)
    setFieldErrors({})
    setSubmitting(true)
    try {
      if (mode === 'login') await login(email, password)
      else await register(name, email, password)
    } catch (err) {
      if (err instanceof ApiError && err.details) {
        setFieldErrors(Object.fromEntries(err.details.map((d) => [d.field, d.message])))
      }
      setError(errorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-white px-4">
      <div className="w-full max-w-sm rounded-2xl border border-neutral-200 px-8 py-9 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
        <h1 className="mb-7 text-center text-3xl font-semibold text-neutral-900">
          {mode === 'login' ? 'Login' : 'Create account'}
        </h1>

        <a
          href={config?.google ? `${API_BASE}/auth/google` : undefined}
          aria-disabled={!config?.google}
          title={config && !config.google ? 'Google sign-in is not configured on the server' : undefined}
          className={`flex h-11 w-full items-center justify-center gap-2.5 rounded-lg bg-brand-100 text-sm text-neutral-900 transition-colors ${
            config?.google ? 'hover:bg-brand-200/70' : 'cursor-not-allowed opacity-60'
          }`}
        >
          <GoogleIcon />
          Login with Google
        </a>
        {config && !config.google && (
          <p className="mt-1.5 text-center text-[11px] text-neutral-400">Google sign-in is not configured on this server.</p>
        )}

        <div className="my-5 flex items-center gap-3 text-xs text-neutral-400">
          <span className="h-px flex-1 bg-neutral-200" />
          or sign up through email
          <span className="h-px flex-1 bg-neutral-200" />
        </div>

        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
          {mode === 'register' && (
            <TextField
              label="Full name"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={fieldErrors.name}
            />
          )}
          <TextField
            label="Email ID"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={fieldErrors.email}
          />
          <TextField
            label="Password"
            type="password"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={fieldErrors.password}
          />

          {error && !Object.keys(fieldErrors).length && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </p>
          )}

          <Button type="submit" size="lg" loading={submitting} className="mt-2 w-full">
            {mode === 'login' ? 'Login' : 'Create account'}
          </Button>
        </form>

        <p className="mt-5 text-center text-xs text-neutral-500">
          {mode === 'login' ? 'New here?' : 'Already have an account?'}{' '}
          <button
            onClick={() => {
              setMode(mode === 'login' ? 'register' : 'login')
              setError(null)
              setFieldErrors({})
            }}
            className="font-medium text-brand-700 hover:underline"
          >
            {mode === 'login' ? 'Create an account' : 'Log in'}
          </button>
        </p>
      </div>
    </div>
  )
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 48 48" className="size-4" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}
