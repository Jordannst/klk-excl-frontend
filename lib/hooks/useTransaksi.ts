'use client'

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api, { transaksiApi } from '../api'
import {
  forgetInvoice,
  invoiceKeys,
  refreshInvoiceLists,
  refreshOnConflict,
  transaksiKeys,
} from './invoice-cache'
import type { CreateTransaksiPayload, DeleteTransaksiRequest, Invoice, UpdateTransaksiPayload } from '../types'

export { transaksiKeys }

// Get all transactions
export function useTransaksiList() {
  return useQuery({
    queryKey: transaksiKeys.list(),
    queryFn: () => transaksiApi.getAll(),
  })
}

// Get transaction by ID
export function useTransaksi(id: number | null) {
  return useQuery({
    queryKey: transaksiKeys.detail(id!),
    queryFn: () => transaksiApi.getById(id!),
    enabled: id !== null,
  })
}

// Create transaction mutation
export function useCreateTransaksi() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (payload: CreateTransaksiPayload) => transaksiApi.create(payload),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: transaksiKeys.lists() })

      if (data.invoiceId) {
        queryClient.invalidateQueries({ queryKey: invoiceKeys.detail(data.invoiceId) })
        refreshInvoiceLists(queryClient)
      }
    },
  })
}

// Update transaction mutation
export function useUpdateTransaksi() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: UpdateTransaksiPayload }) =>
      transaksiApi.update(id, payload),
    onSuccess: (data) => {
      // Update cache for this specific transaction
      queryClient.setQueryData(transaksiKeys.detail(data.id), data)
      // Invalidate list
      queryClient.invalidateQueries({ queryKey: transaksiKeys.lists() })
      // Also invalidate invoice queries since total may have changed
      if (data.invoiceId) {
        refreshInvoiceLists(queryClient)
        return queryClient.invalidateQueries({ queryKey: invoiceKeys.detail(data.invoiceId) })
      }
    },
    onError: (error) => refreshOnConflict(queryClient, error),
  })
}

export interface TransaksiSearchResult {
  id: number
  noResi: string
  tanggal: string | null
  pengirim: string
  penerima: string
  invoice: {
    id: number
    title: string
    deletedAt: string | null
  }
}

// Search transactions by No STT fragment (min 3 chars)
export function useSearchTransaksi(q: string) {
  const query = q.trim()
  return useQuery({
    queryKey: [...transaksiKeys.searches(), query] as const,
    queryFn: async () => {
      const response = await api.get<{ results: TransaksiSearchResult[] }>(
        '/transaksi/search',
        { params: { q: query } }
      )
      return response.data.results
    },
    enabled: query.length >= 3,
  })
}

// Delete transaction mutation
export function useDeleteTransaksi() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (request: DeleteTransaksiRequest) => transaksiApi.delete(request),
    networkMode: 'always',
    onSuccess: async ({ invoiceId, invoiceDeleted }, { id }) => {
      queryClient.removeQueries({ queryKey: transaksiKeys.detail(id) })
      void queryClient.invalidateQueries({ queryKey: transaksiKeys.lists() })
      refreshInvoiceLists(queryClient)
      if (!invoiceId) return
      if (invoiceDeleted) {
        await forgetInvoice(queryClient, invoiceId)
        return
      }
      const queryKey = invoiceKeys.detail(invoiceId)
      await queryClient.cancelQueries({ queryKey })
      // Do not resurrect a committed delete if the follow-up GET fails.
      queryClient.setQueryData<Invoice | null>(queryKey, (invoice) => {
        if (!invoice) return invoice
        const transactions = invoice.transactions.filter((row) => row.id !== id)
        return {
          ...invoice,
          transactions,
          count: transactions.length,
          total: transactions.reduce((sum, row) => sum + row.total, 0),
        }
      })
      await queryClient.invalidateQueries({ queryKey })
    },
    onError: (error) => refreshOnConflict(queryClient, error),
  })
}

