import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { api, ApiError, type AppConfig, type User } from '../lib/api'
import { syncInBackground } from '../lib/push'

type AuthState = {
  user: User | null
  loading: boolean
  config: AppConfig
  login: (username: string, password: string) => Promise<void>
  register: (username: string, password: string, displayName: string) => Promise<void>
  logout: () => Promise<void>
  refreshUser: () => Promise<void>
}

const DEFAULT_CONFIG: AppConfig = { allowRegistration: true, allowPublicShare: true, icpNumber: '' }
const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG)

  useEffect(() => {
    let alive = true
    api
      .config()
      .then((res) => {
        if (alive) setConfig(res)
      })
      .catch(() => {
        // 配置读取失败时沿用默认值，避免登录页无法打开
      })
    api
      .me()
      .then((res) => {
        if (alive) setUser(res.user)
      })
      .catch(() => {
        if (alive) setUser(null)
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [])

  const login = useCallback(async (username: string, password: string) => {
    const res = await api.login(username, password)
    setUser(res.user)
  }, [])

  const register = useCallback(async (username: string, password: string, displayName: string) => {
    const res = await api.register(username, password, displayName)
    setUser(res.user)
  }, [])

  const refreshUser = useCallback(async () => {
    const res = await api.me()
    setUser(res.user)
  }, [])

  const logout = useCallback(async () => {
    try {
      await api.logout()
    } catch {
      // ignore
    }
    setUser(null)
  }, [])

  const value = useMemo(
    () => ({ user, loading, config, login, register, logout, refreshUser }),
    [user, loading, config, login, register, logout, refreshUser]
  )

  // 登录后静默续订推送：权限已授权时用户无感，iOS 凭证被吊销也能自动恢复
  useEffect(() => {
    if (user) syncInBackground()
  }, [user])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message
  if (err instanceof Error) return err.message
  return '出了点问题，稍后再试'
}
