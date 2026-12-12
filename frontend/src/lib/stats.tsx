import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api } from './api'
import { useInterval } from './hooks'
import type { Stats } from './types'

interface StatsState {
  stats: Stats | null
  refreshStats: () => void
}

const StatsContext = createContext<StatsState | null>(null)

/** Sidebar counts and sender usage, refreshed every few seconds and after actions. */
export function StatsProvider({ children }: { children: ReactNode }) {
  const [stats, setStats] = useState<Stats | null>(null)

  const refreshStats = useCallback(() => {
    api<Stats>('/emails/stats')
      .then(setStats)
      .catch(() => undefined) // the sidebar just keeps the last known numbers
  }, [])

  useEffect(refreshStats, [refreshStats])
  useInterval(refreshStats, 5000)

  return <StatsContext.Provider value={{ stats, refreshStats }}>{children}</StatsContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useStats(): StatsState {
  const ctx = useContext(StatsContext)
  if (!ctx) throw new Error('useStats must be used inside StatsProvider')
  return ctx
}
