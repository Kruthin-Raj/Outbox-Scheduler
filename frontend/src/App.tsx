import type { ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AppLayout } from './components/layout/AppLayout'
import { LoadingBlock } from './components/ui/Spinner'
import { useAuth } from './lib/auth'
import { AuthCallbackPage } from './pages/AuthCallbackPage'
import { ComposePage } from './pages/ComposePage'
import { EmailDetailPage } from './pages/EmailDetailPage'
import { LoginPage } from './pages/LoginPage'
import { MailboxPage } from './pages/MailboxPage'

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <LoadingBlock />
  if (!user) return <Navigate to="/login" replace />
  return children
}

/** "/" goes to Scheduled, keeping any query string (Slack's OAuth returns to /?slack=...). */
function HomeRedirect() {
  const { search } = useLocation()
  return <Navigate to={{ pathname: '/scheduled', search }} replace />
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/auth/callback" element={<AuthCallbackPage />} />
      <Route
        element={
          <RequireAuth>
            <AppLayout />
          </RequireAuth>
        }
      >
        <Route index element={<HomeRedirect />} />
        {/* key: switching tabs remounts the list, resetting search and page */}
        <Route path="/scheduled" element={<MailboxPage key="scheduled" tab="scheduled" />} />
        <Route path="/sent" element={<MailboxPage key="sent" tab="sent" />} />
        <Route path="/emails/:id" element={<EmailDetailPage />} />
        <Route path="/compose" element={<ComposePage />} />
      </Route>
      <Route path="*" element={<HomeRedirect />} />
    </Routes>
  )
}
