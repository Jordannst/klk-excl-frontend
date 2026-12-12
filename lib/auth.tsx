"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { useQueryClient } from "@tanstack/react-query"
import { backendOrigin } from "./api-base"
import { endSession, hasPendingLogout, loginFailure, logoutPendingKey, type LoginResult } from "./auth-session"

interface AuthContextType {
  isAuthenticated: boolean
  isLoading: boolean
  user: { id: number; username: string } | null
  login: (username: string, password: string) => Promise<LoginResult>
  logout: () => Promise<void>
  checkAuth: () => Promise<boolean>
}

const AuthContext = React.createContext<AuthContextType | undefined>(undefined)

const API_BASE = backendOrigin

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = React.useState(false)
  const [isLoading, setIsLoading] = React.useState(true)
  const [user, setUser] = React.useState<{ id: number; username: string } | null>(null)
  const [logoutState, setLogoutState] = React.useState<"idle" | "pending" | "failed">("idle")
  const authRevision = React.useRef(0)
  const queryClient = useQueryClient()
  const router = useRouter()

  const clearSession = React.useCallback(() => {
    authRevision.current++
    setUser(null)
    setIsAuthenticated(false)
    setIsLoading(false)
    queryClient.clear()
  }, [queryClient])

  // Check authentication status on mount
  const checkAuth = React.useCallback(async () => {
    if (hasPendingLogout()) {
      clearSession()
      setLogoutState("failed")
      return false
    }
    const revision = ++authRevision.current
    try {
      let response = await fetch(`${API_BASE}/api/auth/me`, {
        credentials: "include",
      })
      if (response.status === 401 && revision === authRevision.current) {
        const refreshResponse = await fetch(`${API_BASE}/api/auth/refresh`, {
          method: "POST",
          credentials: "include",
        })
        if (refreshResponse.ok && revision === authRevision.current) {
          response = await fetch(`${API_BASE}/api/auth/me`, {
            credentials: "include",
          })
        }
      }
      const data = response.ok ? await response.json() : null
      if (revision !== authRevision.current) return false
      setUser(data?.user ?? null)
      setIsAuthenticated(Boolean(data?.user))
      return Boolean(data?.user)
    } catch {
      if (revision !== authRevision.current) return false
      setUser(null)
      setIsAuthenticated(false)
      return false
    } finally {
      if (revision === authRevision.current) setIsLoading(false)
    }
  }, [clearSession])

  React.useEffect(() => {
    checkAuth()
    const syncLogout = (event: StorageEvent) => {
      if (event.key !== logoutPendingKey) return
      clearSession()
      setLogoutState(event.newValue ? "failed" : "idle")
      if (!event.newValue) router.replace("/login")
    }
    window.addEventListener("storage", syncLogout)
    return () => window.removeEventListener("storage", syncLogout)
  }, [checkAuth, clearSession, router])

  const login = async (username: string, password: string): Promise<LoginResult> => {
    try {
      const response = await fetch(`${API_BASE}/api/auth/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({ username, password }),
      })

      if (response.ok) {
        if (await checkAuth()) return { success: true }
        return { success: false, status: 0, error: "Sesi belum dapat dikonfirmasi. Silakan coba lagi." }
      }

      return await loginFailure(response)
    } catch {
      return { success: false, status: 0, error: "Tidak dapat terhubung. Periksa koneksi lalu coba lagi." }
    }
  }

  const logout = async () => {
    if (logoutState === "pending") return
    clearSession()
    setLogoutState("pending")
    if (!await endSession(`${API_BASE}/api/auth/logout`)) {
      setLogoutState("failed")
      return
    }
    setLogoutState("idle")
    router.replace("/login")
  }

  if (logoutState !== "idle") {
    return (
      <main className="grid min-h-screen place-items-center bg-klk-canvas p-4">
        <div className="max-w-sm rounded-xl border border-klk-line bg-white p-6 text-center text-klk-ink">
          {logoutState === "pending" ? (
            <p role="status">Sedang keluar…</p>
          ) : (
            <>
              <p role="alert" className="font-semibold">Sesi mungkin masih aktif.</p>
              <p className="mt-2 text-sm">Periksa koneksi dan coba keluar lagi sebelum meninggalkan perangkat ini.</p>
              <button type="button" onClick={logout} className="mt-4 rounded-lg bg-klk-green px-4 py-2 text-sm font-semibold text-white">
                Coba keluar lagi
              </button>
            </>
          )}
        </div>
      </main>
    )
  }

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated,
        isLoading,
        user,
        login,
        logout,
        checkAuth,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = React.useContext(AuthContext)
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider")
  }
  return context
}
