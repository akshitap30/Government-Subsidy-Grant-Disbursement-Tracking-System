import React, { createContext, useContext, useState, useEffect, useCallback } from 'react'
import type { BeneficiaryResponse } from '@/types/beneficiary'
import { DEMO_BENEFICIARIES } from '@/lib/demoData'
import axios from 'axios'
import { useQueryClient } from '@tanstack/react-query'

export type UserRole = 'ADMIN' | 'OFFICER' | 'BENEFICIARY'
export type BackendRole = 'ADMINISTRATOR' | 'FIELD_OFFICER' | 'FIELD_VERIFICATION_OFFICER' | 'DISTRICT_OFFICER' | 'SANCTIONING_OFFICER' | 'FINANCE_OFFICER' | 'BENEFICIARY' | 'AUDITOR'
export interface AuthenticatedIdentity { id: string; email: string; role: BackendRole; officerId?: string | null; beneficiaryId?: string | null }

interface AuthContextType {
  role: UserRole
  setRole: (role: UserRole) => void
  officerId: string
  setOfficerId: (id: string) => void
  beneficiaryId: string
  setBeneficiaryId: (id: string) => void
  currentBeneficiary: BeneficiaryResponse | null
  setCurrentBeneficiary: (b: BeneficiaryResponse | null) => void
  isDemoDataMode: boolean
  setIsDemoDataMode: (enabled: boolean) => void
  backendOnline: boolean | null
  checkBackendStatus: () => Promise<boolean>
  authenticated: boolean
  sessionUser: AuthenticatedIdentity | null
  signIn: (email: string, password: string, workspace?: UserRole, officerRole?: BackendRole) => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)
const authTransport = axios.create({ baseURL: import.meta.env.VITE_API_BASE_URL || '' })
let lastReadyAt = 0

export async function waitForAuthService() {
  if (Date.now() - lastReadyAt < 15_000) return
  // A sleeping Render instance can outlast an individual Vercel proxy request.
  // Retry the read-only probe so credentials are submitted only once.
  const deadline = Date.now() + 300_000
  while (Date.now() < deadline) {
    try {
      const response = await authTransport.get('/actuator/health/readiness', {
        timeout: Math.min(20_000, Math.max(1, deadline - Date.now())),
        params: { t: Date.now() },
      })
      if (response.data?.status === 'UP') {
        lastReadyAt = Date.now()
        return
      }
    } catch (error) {
      if (!axios.isAxiosError(error)) throw error
      const status = error.response?.status
      if (status && status < 500 && status !== 429) {
        throw new Error('The account service is unavailable. Please try again later.')
      }
    }
    await new Promise(resolve => setTimeout(resolve, 3000))
  }
  throw new Error('The server is taking longer than usual to start. Please try again.')
}

const STORAGE_KEY_ROLE = 'sgdts_demo_role'
const STORAGE_KEY_OFFICER = 'sgdts_demo_officer'
const STORAGE_KEY_BENEFICIARY = 'sgdts_demo_beneficiary'
const STORAGE_KEY_DEMO_DATA = 'sgdts_demo_data_mode'
const STORAGE_KEY_ACCESS_TOKEN = 'sgdts_access_token'
const STORAGE_KEY_SESSION_USER = 'sgdts_session_user'

type LoginResponse = { success: boolean; data: { accessToken: string; expiresAt: string; user: AuthenticatedIdentity }; message?: string }

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const cache = useQueryClient()
  const [role, setRoleState] = useState<UserRole>(() => {
    return (localStorage.getItem(STORAGE_KEY_ROLE) as UserRole) || 'ADMIN'
  })

  const [officerId, setOfficerIdState] = useState<string>(() => {
    return localStorage.getItem(STORAGE_KEY_OFFICER) || 'OFFICER-001'
  })

  const [beneficiaryId, setBeneficiaryIdState] = useState<string>(() => {
    return localStorage.getItem(STORAGE_KEY_BENEFICIARY) || DEMO_BENEFICIARIES[0].id
  })

  // Default to true so user gets an immediate, fully functional interactive experience
  const [isDemoDataMode, setIsDemoDataModeState] = useState<boolean>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_DEMO_DATA)
    return saved !== null ? saved === 'true' : true
  })

  const [currentBeneficiary, setCurrentBeneficiary] = useState<BeneficiaryResponse | null>(() => DEMO_BENEFICIARIES[0])
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null)
  const [sessionUser, setSessionUser] = useState<AuthenticatedIdentity | null>(() => {
    try { return JSON.parse(sessionStorage.getItem(STORAGE_KEY_SESSION_USER) || 'null') as AuthenticatedIdentity | null } catch { return null }
  })
  const authenticated = Boolean(sessionStorage.getItem(STORAGE_KEY_ACCESS_TOKEN) && sessionUser)

  const signIn = async (email: string, password: string, workspace?: UserRole, officerRole?: BackendRole) => {
    await waitForAuthService()
    const response = await authTransport.post<LoginResponse>('/api/v1/auth/login', { email, password }, { timeout: 45_000 })
      .catch((error: unknown) => {
        if (!axios.isAxiosError(error)) throw error
        if (error.response?.data?.message) throw new Error(error.response.data.message)
        throw new Error('The server did not complete sign-in. Please try again.')
      })
    const { accessToken, user } = response.data.data
    const accountWorkspace = user.role === 'ADMINISTRATOR' || user.role === 'AUDITOR' ? 'ADMIN'
      : user.role === 'BENEFICIARY' ? 'BENEFICIARY' : 'OFFICER'
    if ((workspace && workspace !== accountWorkspace) || (officerRole && officerRole !== user.role)) {
      try {
        await authTransport.post('/api/v1/auth/logout', {}, {
          headers: { Authorization: `Bearer ${accessToken}` }, timeout: 5000,
        })
      } catch { /* The unused session expires on the server. */ }
      if (workspace === 'OFFICER' && accountWorkspace === 'OFFICER') {
        throw new Error('The selected officer type does not match this account. Check the officer type and email.')
      }
      const label = accountWorkspace === 'ADMIN' ? 'Administrator'
        : accountWorkspace === 'BENEFICIARY' ? 'Beneficiary' : 'Officer'
      throw new Error(`This account uses the ${label} workspace. Select it and sign in again.`)
    }
    cache.clear()
    setCurrentBeneficiary(null)
    sessionStorage.setItem(STORAGE_KEY_ACCESS_TOKEN, accessToken)
    sessionStorage.setItem(STORAGE_KEY_SESSION_USER, JSON.stringify(user))
    setSessionUser(user)
    setOfficerIdState(user.officerId || '')
    setRoleState(user.role === 'ADMINISTRATOR' ? 'ADMIN' : user.role === 'BENEFICIARY' ? 'BENEFICIARY' : 'OFFICER')
    setIsDemoDataModeState(false)
    localStorage.setItem(STORAGE_KEY_DEMO_DATA, 'false')
    setBackendOnline(true)
  }

  const signOut = async () => {
    const token = sessionStorage.getItem(STORAGE_KEY_ACCESS_TOKEN)
    if (token) { try { await authTransport.post('/api/v1/auth/logout', {}, { headers: { Authorization: `Bearer ${token}` }, timeout: 5000 }) } catch { /* Session expiry still clears the local credential. */ } }
    sessionStorage.removeItem(STORAGE_KEY_ACCESS_TOKEN)
    sessionStorage.removeItem(STORAGE_KEY_SESSION_USER)
    setSessionUser(null)
    setCurrentBeneficiary(null)
    cache.clear()
  }

  const checkBackendStatus = useCallback(async (): Promise<boolean> => {
    try {
      const res = await authTransport.get('/actuator/health/readiness', { timeout: 5000, params: { t: Date.now() } })
      const isUp = res.data?.status === 'UP'
      lastReadyAt = isUp ? Date.now() : 0
      setBackendOnline(isUp)
      return isUp
    } catch {
      lastReadyAt = 0
      setBackendOnline(false)
      return false
    }
  }, [])

  useEffect(() => {
    // Probe Spring on every app start, even if this browser previously saved
    // Demo mode. If the live service is ready, prefer its data automatically
    // so a stale localStorage preference cannot hide a working backend.
    let active = true
    void checkBackendStatus().then((online) => {
      if (active && online && localStorage.getItem(STORAGE_KEY_DEMO_DATA) !== 'false') {
        setIsDemoDataModeState(false)
        localStorage.setItem(STORAGE_KEY_DEMO_DATA, 'false')
      }
    })
    return () => { active = false }
  }, [checkBackendStatus])

  const setRole = (newRole: UserRole) => {
    if (authenticated && !isDemoDataMode) return
    setRoleState(newRole)
    localStorage.setItem(STORAGE_KEY_ROLE, newRole)
  }

  const setOfficerId = (id: string) => {
    setOfficerIdState(id)
    localStorage.setItem(STORAGE_KEY_OFFICER, id)
  }

  const setBeneficiaryId = (id: string) => {
    setBeneficiaryIdState(id)
    localStorage.setItem(STORAGE_KEY_BENEFICIARY, id)
  }

  const setIsDemoDataMode = (enabled: boolean) => {
    setIsDemoDataModeState(enabled)
    localStorage.setItem(STORAGE_KEY_DEMO_DATA, String(enabled))
  }

  return (
    <AuthContext.Provider
      value={{
        role: isDemoDataMode || !sessionUser ? role : sessionUser.role === 'ADMINISTRATOR' ? 'ADMIN'
          : sessionUser.role === 'BENEFICIARY' ? 'BENEFICIARY' : 'OFFICER',
        setRole,
        officerId: isDemoDataMode ? officerId : sessionUser?.officerId || '',
        setOfficerId,
        beneficiaryId: isDemoDataMode ? beneficiaryId : sessionUser?.beneficiaryId || '',
        setBeneficiaryId,
        currentBeneficiary: isDemoDataMode || currentBeneficiary?.id === sessionUser?.beneficiaryId ? currentBeneficiary : null,
        setCurrentBeneficiary,
        isDemoDataMode,
        setIsDemoDataMode,
        backendOnline,
        checkBackendStatus,
      authenticated,
      sessionUser,
      signIn,
      signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
