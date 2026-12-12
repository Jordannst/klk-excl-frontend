export type LoginResult =
  | { success: true }
  | { success: false; error: string; status: number; attemptsRemaining?: number; lockedUntil?: number }

export function resetRateLimit(retryAfter: string | null) {
  // Both API limiters send seconds. Ignore invalid delays and values that overflow setTimeout.
  const seconds = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) : 0
  const waitSeconds = seconds * 1000 <= 2_147_483_647 ? seconds : 0
  const minutes = Math.floor(waitSeconds / 60)
  const remainder = waitSeconds % 60
  const duration = [minutes && `${minutes} menit`, remainder && `${remainder} detik`].filter(Boolean).join(" ")
  return {
    waitSeconds,
    message: `Permintaan reset password sedang dibatasi. Tunggu ${duration || "beberapa menit"} sebelum mencoba lagi.`,
  }
}

export async function loginFailure(response: Response): Promise<LoginResult> {
  const status = response.status
  const data = await response.json().catch(() => null)
  if (status === 401) {
    const remaining = data?.attemptsRemaining
    return {
      success: false,
      status,
      error: "Username atau password salah.",
      attemptsRemaining: Number.isInteger(remaining) && remaining >= 0 ? remaining : undefined,
    }
  }
  if (status === 423) {
    const until = Date.parse(data?.lockedUntil)
    return {
      success: false,
      status,
      error: "Akun dikunci sementara.",
      lockedUntil: Number.isFinite(until) ? until : undefined,
    }
  }
  return {
    success: false,
    status,
    error: status === 429
      ? "Terlalu banyak permintaan. Coba lagi nanti."
      : "Layanan login sedang bermasalah. Silakan coba lagi.",
  }
}

// Persist only the pending state. A reload must not reopen an unconfirmed session.
export const logoutPendingKey = "klk_logout_pending"

export function hasPendingLogout() {
  try {
    return localStorage.getItem(logoutPendingKey) === "1"
  } catch {
    return false
  }
}

export async function fetchSession(apiBase: string, isCurrent: () => boolean) {
  // A check can retry /me once in total, including after a successful refresh.
  let retried = false
  let refreshed = false
  while (isCurrent()) {
    const response = await fetch(`${apiBase}/api/auth/me`, { credentials: "include" }).catch(() => null)
    if (!retried && (!response || response.status >= 500)) {
      retried = true
      continue
    }
    if (response?.status !== 401 || refreshed || !isCurrent()) return response
    const refresh = await fetch(`${apiBase}/api/auth/refresh`, {
      method: "POST",
      credentials: "include",
    })
    if (!refresh.ok) return response
    refreshed = true
  }
  return null
}

export async function endSession(url: string): Promise<boolean> {
  try {
    localStorage.setItem(logoutPendingKey, "1")
  } catch {
    // Keep the in-memory screen locked even if storage is unavailable.
  }
  try {
    const response = await fetch(url, {
      method: "POST",
      credentials: "include",
      signal: AbortSignal.timeout(15_000),
    })
    if (!response.ok) return false
  } catch {
    return false
  }
  try {
    localStorage.removeItem(logoutPendingKey)
  } catch {
    // The server has cleared its cookies.
  }
  return true
}
