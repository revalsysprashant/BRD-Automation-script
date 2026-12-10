import { createContext, useContext, useState, type ReactNode } from 'react'
import type { BrdService } from './brdService'
import { ApiBrdService } from './apiBrdService'
import { MockBrdService } from './mockBrdService'

const BrdServiceContext = createContext<BrdService | null>(null)

type ProviderProps = {
  service?: BrdService
  children: ReactNode
}

/**
 * Default: ApiBrdService (Re-login → Playwright via local API).
 * Pass `service` to override (e.g. MockBrdService in tests).
 */
export function BrdServiceProvider({ service, children }: ProviderProps) {
  const [fallback] = useState(() => {
    if (import.meta.env.VITE_USE_MOCK === 'true') {
      return new MockBrdService() as BrdService
    }
    return new ApiBrdService() as BrdService
  })
  const value = service ?? fallback
  return (
    <BrdServiceContext.Provider value={value}>
      {children}
    </BrdServiceContext.Provider>
  )
}

export function useBrdService(): BrdService {
  const ctx = useContext(BrdServiceContext)
  if (!ctx) {
    throw new Error('useBrdService must be used within BrdServiceProvider')
  }
  return ctx
}
