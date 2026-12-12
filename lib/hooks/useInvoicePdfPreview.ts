"use client"

import * as React from "react"

import { downloadInvoicePdf } from "@/lib/api"

/** Wait after typing: one render per pause, not per key. */
export const INVOICE_PDF_PREVIEW_DEBOUNCE_MS = 800
/** Wait after a click setting (`quickKey` changed), and for the first preview. */
export const INVOICE_PDF_PREVIEW_QUICK_DEBOUNCE_MS = 300

interface InvoicePdfPreview {
  /** Object URL of the latest rendered PDF, or null before the first one. */
  url: string | null
  /** True from the moment the payload changes until its PDF arrives or fails. */
  isLoading: boolean
  /** True when the latest request failed; `url` keeps the last good PDF. */
  error: boolean
  retry: () => void
}

/**
 * Renders the invoice PDF on the backend shortly after the payload stops
 * changing, so the editor always shows the real file the user will download.
 * `quickKey` names the part of the payload set by clicks rather than typing.
 */
export function useInvoicePdfPreview(payload: unknown, enabled: boolean, quickKey = ""): InvoicePdfPreview {
  // Keep the previous frame alive until the next one has loaded.
  const urls = React.useRef<string[]>([])
  const [currentUrl, setCurrentUrl] = React.useState<string | null>(null)
  const [settled, setSettled] = React.useState<{ key: string; ok: boolean } | null>(null)
  const [retryCount, setRetryCount] = React.useState(0)

  // Compare by content, not identity: an invoice refetch hands over new arrays
  // with the same rows, and that must not trigger another render.
  const payloadKey = React.useMemo(() => JSON.stringify(payload), [payload])
  const requestKey = `${retryCount}:${payloadKey}`

  const payloadRef = React.useRef(payload)
  const hasPreviewRef = React.useRef(false)
  React.useEffect(() => {
    payloadRef.current = payload
    hasPreviewRef.current = currentUrl !== null
  })

  const lastQuickKeyRef = React.useRef(quickKey)

  React.useEffect(() => {
    if (!enabled) return

    const quick = !hasPreviewRef.current || lastQuickKeyRef.current !== quickKey
    lastQuickKeyRef.current = quickKey

    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const pdf = await downloadInvoicePdf(payloadRef.current, controller.signal)
        if (controller.signal.aborted) return
        const nextUrl = URL.createObjectURL(pdf)
        urls.current.push(nextUrl)
        if (urls.current.length > 2) URL.revokeObjectURL(urls.current.shift()!)
        setCurrentUrl(nextUrl)
        setSettled({ key: requestKey, ok: true })
      } catch {
        if (controller.signal.aborted) return
        setSettled({ key: requestKey, ok: false })
      }
    }, quick ? INVOICE_PDF_PREVIEW_QUICK_DEBOUNCE_MS : INVOICE_PDF_PREVIEW_DEBOUNCE_MS)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [requestKey, enabled, quickKey])

  // A missing signature disables previews. Closing the editor unmounts it.
  React.useEffect(() => {
    if (!enabled) {
      setCurrentUrl(null)
      setSettled(null)
      return
    }
    const liveUrls = urls.current
    return () => {
      for (const url of liveUrls.splice(0)) URL.revokeObjectURL(url)
    }
  }, [enabled])

  const retry = React.useCallback(() => setRetryCount((count) => count + 1), [])

  return {
    url: enabled ? currentUrl : null,
    isLoading: enabled && settled?.key !== requestKey,
    error: enabled && settled?.key === requestKey && !settled.ok,
    retry,
  }
}
