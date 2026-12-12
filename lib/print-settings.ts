import type { InvoicePrintSettings } from "./types"

// Debounce, close and download can all flush the same draft. Serialize saves
// so an earlier response cannot replace a more recent choice.
export function createPrintSettingsSaver(
  initial: InvoicePrintSettings,
  save: (settings: InvoicePrintSettings) => Promise<unknown>
) {
  let persisted = JSON.stringify(initial)
  let queue = Promise.resolve()
  return (settings: InvoicePrintSettings) => {
    const key = JSON.stringify(settings)
    const pending = queue.then(async () => {
      if (persisted === key) return
      await save(settings)
      persisted = key
    })
    // A failed save is reported to its caller. Subsequent edits may retry.
    queue = pending.catch(() => {})
    return pending
  }
}
