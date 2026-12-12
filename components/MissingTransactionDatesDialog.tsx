"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { Transaksi } from "@/lib/types"

interface MissingTransactionDatesDialogProps {
  rows: Transaksi[]
  isSaving: boolean
  onCancel: () => void
  onConfirm: (dates: { id: number; tanggal: string }[]) => void
}

export function MissingTransactionDatesDialog({
  rows, isSaving, onCancel, onConfirm,
}: MissingTransactionDatesDialogProps) {
  const dialog = React.useRef<HTMLDialogElement>(null)

  React.useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSaving) return
    const fields = new FormData(event.currentTarget)
    onConfirm(rows.map(({ id }) => ({ id, tanggal: String(fields.get(String(id))) })))
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="missing-dates-title"
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-2xl bg-white text-klk-ink shadow-xl backdrop:bg-black/50"
      onCancel={(event) => {
        event.preventDefault()
        if (!isSaving) onCancel()
      }}
    >
      <form className="flex max-h-[85dvh] flex-col" onSubmit={submit}>
        <header className="space-y-1 border-b border-klk-line p-5">
          <h3 id="missing-dates-title" className="text-base font-semibold">Lengkapi tanggal transaksi</h3>
          <p className="text-sm text-klk-ink-2">
            Isi tanggal yang kosong sebelum mengaktifkan kolom tanggal. Tanggal yang sudah ada tetap tersimpan.
          </p>
        </header>
        <div className="space-y-3 overflow-y-auto p-5">
          {rows.map(({ id, noResi, penerima }) => (
            <label key={id} className="grid gap-2 text-sm sm:grid-cols-[1fr_165px] sm:items-center">
              <span className="min-w-0 break-words">
                <span className="block font-semibold">STT {noResi}</span>
                <span className="text-klk-ink-3">{penerima}</span>
              </span>
              <Input type="date" name={String(id)} required disabled={isSaving} />
            </label>
          ))}
        </div>
        <footer className="flex flex-wrap justify-end gap-2 border-t border-klk-line p-4">
          <Button type="button" variant="outline" onClick={onCancel} disabled={isSaving}>Batal</Button>
          <Button type="submit" disabled={isSaving}>
            {isSaving ? "Menyimpan..." : "Simpan dan aktifkan"}
          </Button>
        </footer>
      </form>
    </dialog>
  )
}
