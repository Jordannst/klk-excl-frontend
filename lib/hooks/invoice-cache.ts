import type { QueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import type { Invoice } from '../types'

export const invoiceKeys = {
  all: ['invoices'] as const,
  lists: () => [...invoiceKeys.all, 'list'] as const,
  list: () => [...invoiceKeys.lists()] as const,
  details: () => [...invoiceKeys.all, 'detail'] as const,
  detail: (id: number | null) => [...invoiceKeys.details(), id] as const,
  trash: () => [...invoiceKeys.all, 'trash'] as const,
}

export const transaksiKeys = {
  all: ['transaksi'] as const,
  lists: () => [...transaksiKeys.all, 'list'] as const,
  list: () => [...transaksiKeys.lists()] as const,
  details: () => [...transaksiKeys.all, 'detail'] as const,
  detail: (id: number) => [...transaksiKeys.details(), id] as const,
  searches: () => [...transaksiKeys.all, 'search'] as const,
}

export function refreshInvoiceLists(client: QueryClient) {
  void client.invalidateQueries({ queryKey: invoiceKeys.lists() })
  // A stale STT hit can navigate to an invoice that is now in the trash.
  void client.resetQueries({ queryKey: transaksiKeys.searches() })
}

export async function cacheInvoice(client: QueryClient, invoice: Invoice) {
  const queryKey = invoiceKeys.detail(invoice.id)
  await client.cancelQueries({ queryKey })
  client.setQueryData(queryKey, invoice)
  refreshInvoiceLists(client)
}

export async function forgetInvoice(client: QueryClient, id: number) {
  const queryKey = invoiceKeys.detail(id)
  await client.cancelQueries({ queryKey })
  client.setQueryData(queryKey, null)
  client.removeQueries({ queryKey, type: 'inactive' })
}

export async function refreshOnConflict(client: QueryClient, error: unknown) {
  if (!isAxiosError(error) || ![404, 409].includes(error.response?.status ?? 0)) return
  await Promise.all([
    client.invalidateQueries({ queryKey: invoiceKeys.all }),
    client.invalidateQueries({ queryKey: transaksiKeys.lists() }),
    client.resetQueries({ queryKey: transaksiKeys.searches() }),
  ])
}
