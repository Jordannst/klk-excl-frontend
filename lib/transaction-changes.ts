import type { Transaksi, UpdateTransaksiPayload } from './types'

type EditedValues = Pick<Transaksi, 'coly' | 'berat' | 'min' | 'tarif' | 'noResi' | 'pengirim' | 'penerima'> & {
  tanggal?: string | null
  keterangan?: string
}

export function transactionPreviewTotal(original: Transaksi, edited: Pick<Transaksi, 'berat' | 'min' | 'tarif'>) {
  const { berat, min, tarif } = edited
  if (berat === original.berat && min === original.min && tarif === original.tarif) return original.total
  return Math.max(berat, min) * tarif
}

export function transactionChanges(original: Transaksi, edited: EditedValues): UpdateTransaksiPayload | null {
  if (!original.version) return null
  const changes: Omit<UpdateTransaksiPayload, 'expectedVersion'> = {}
  if (edited.tanggal !== undefined && edited.tanggal !== (original.tanggal?.slice(0, 10) ?? null)) {
    changes.tanggal = edited.tanggal
  }
  for (const key of ['pengirim', 'penerima', 'noResi', 'keterangan'] as const) {
    const value = edited[key]
    if (value !== undefined && value !== (original[key] ?? '')) changes[key] = value.trim()
  }
  for (const key of ['coly', 'berat', 'min', 'tarif'] as const) {
    if (edited[key] !== original[key]) changes[key] = edited[key]
  }
  if (changes.berat !== undefined || changes.min !== undefined || changes.tarif !== undefined) {
    changes.total = transactionPreviewTotal(original, edited)
  }
  return Object.keys(changes).length ? { expectedVersion: original.version, ...changes } : null
}
