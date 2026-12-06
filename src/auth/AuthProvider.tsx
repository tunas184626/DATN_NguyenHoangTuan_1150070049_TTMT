import { useEffect, useMemo, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { AuthContext, type AuthContextValue } from './AuthContext'
import { getSupabaseClient, isAuthConfigured } from '../services/supabaseClient'
import { ApiRequestError, apiRequest } from '../services/apiClient'

type Profile = NonNullable<AuthContextValue['profile']>
const localProfile: Profile = { displayName: 'Local Admin', role: 'admin' }

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(isAuthConfigured)
  const [profileAttempt, setProfileAttempt] = useState(0)
  const [profileResult, setProfileResult] = useState<{
    user: User
    attempt: number
    profile: Profile | null
    error: ApiRequestError | null
  } | null>(null)

  useEffect(() => {
    if (!isAuthConfigured) return
    let active = true
    let unsubscribe: (() => void) | undefined

    void getSupabaseClient()
      .then(async (client) => {
        if (!client || !active) return
        const { data } = await client.auth.getSession()
        if (!active) return
        setUser(data.session?.user ?? null)
        setLoading(false)
        const { data: listener } = client.auth.onAuthStateChange((event, session) => {
          if (!active) return
          const nextUser = session?.user ?? null
          // Background events for the same user keep the current profile and workspace mounted.
          setUser((current) => event !== 'USER_UPDATED' && current?.id === nextUser?.id ? current : nextUser)
          setLoading(false)
        })
        unsubscribe = () => listener.subscription.unsubscribe()
      })
      .catch(() => {
        if (!active) return
        setUser(null)
        setLoading(false)
      })

    return () => {
      active = false
      unsubscribe?.()
    }
  }, [])

  useEffect(() => {
    if (!isAuthConfigured || !user) return
    let active = true
    const controller = new AbortController()
    void apiRequest<{ profile: Profile }>('/auth/me', { method: 'GET', signal: controller.signal })
      .then((response) => {
        if (active) setProfileResult({ user, attempt: profileAttempt, profile: response.profile, error: null })
      })
      .catch((reason) => {
        if (!active) return
        const error = reason instanceof ApiRequestError
          ? reason
          : new ApiRequestError('Không tải được hồ sơ từ API. Kiểm tra backend rồi thử lại.')
        setProfileResult({ user, attempt: profileAttempt, profile: null, error })
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [user, profileAttempt])

  const currentProfile = profileResult?.user === user && profileResult.attempt === profileAttempt ? profileResult : null
  const profileLoading = Boolean(user && !currentProfile)
  const profile = isAuthConfigured ? currentProfile?.profile ?? null : localProfile
  const profileError = currentProfile?.error ?? null

  const value = useMemo(() => ({
    configured: isAuthConfigured,
    loading: loading || profileLoading,
    user,
    profile,
    profileError,
    retryProfile() {
      setProfileAttempt((attempt) => attempt + 1)
    },
    async signIn(email: string, password: string) {
      const client = await getSupabaseClient()
      if (!client) throw new Error('Đăng nhập chưa được cấu hình')
      const { error } = await client.auth.signInWithPassword({ email, password })
      if (error) throw new Error(error.message)
    },
    async signOut() {
      const client = await getSupabaseClient()
      if (!client) return
      const { error } = await client.auth.signOut()
      if (error) throw new Error(error.message)
    },
  }), [loading, profile, profileError, profileLoading, user])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
