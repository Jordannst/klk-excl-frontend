'use client'

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { invoiceApi } from '../api'
import type { AppendInvoicePayload, CreateInvoicePayload, UpdateInvoicePayload } from '../types'
import {
  cacheInvoice,
  forgetInvoice,
  invoiceKeys,
  refreshInvoiceLists,
  refreshOnConflict,
  transaksiKeys,
} from './invoice-cache'

export { invoiceKeys }

// Get all invoices (paginated with search and date filter)
export function useInvoices(
  page = 1,
  limit = 10,
  search = '',
  startDate?: string,
  endDate?: string
) {
  return useQuery({
    queryKey: [...invoiceKeys.list(), page, limit, search, startDate, endDate],
    queryFn: () => invoiceApi.getAll(page, limit, search, startDate, endDate),
  })
}

// Get invoice by ID
export function useInvoice(id: number | null) {
  return useQuery({
    queryKey: invoiceKeys.detail(id),
    queryFn: async () => {
      if (!id || id < 1) return null
      try {
        return await invoiceApi.getById(id)
      } catch (error) {
        // A failed refetch normally retains old rows, even when the invoice has gone.
        if (isAxiosError(error) && error.response?.status === 404) return null
        throw error
      }
    },
    enabled: id !== null && id > 0,
  })
}

// Create invoice mutation
export function useCreateInvoice() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (payload: CreateInvoicePayload) => invoiceApi.create(payload),
    onSuccess: (invoice) => {
      void queryClient.invalidateQueries({ queryKey: transaksiKeys.lists() })
      return cacheInvoice(queryClient, invoice)
    },
  })
}

export function useAppendInvoice() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: AppendInvoicePayload }) =>
      invoiceApi.append(id, payload),
    onSuccess: (invoice) => {
      void queryClient.invalidateQueries({ queryKey: transaksiKeys.lists() })
      return cacheInvoice(queryClient, invoice)
    },
    onError: (error) => refreshOnConflict(queryClient, error),
  })
}

// Update invoice mutation
export function useUpdateInvoice() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: UpdateInvoicePayload }) =>
      invoiceApi.update(id, payload),
    onSuccess: (invoice, { payload }) => {
      if (payload.transactionDates?.length) {
        void queryClient.invalidateQueries({ queryKey: transaksiKeys.lists() })
        void queryClient.invalidateQueries({ queryKey: transaksiKeys.details() })
      }
      return cacheInvoice(queryClient, invoice)
    },
    onError: (error) => refreshOnConflict(queryClient, error),
  })
}

// Delete invoice mutation (soft delete - moves to trash)
export function useDeleteInvoice() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: number) => invoiceApi.delete(id),
    onSuccess: async (_data, id) => {
      await forgetInvoice(queryClient, id)
      refreshInvoiceLists(queryClient)
      queryClient.invalidateQueries({ queryKey: invoiceKeys.trash() })
    },
  })
}

// =============================================================================
// TRASH HOOKS
// =============================================================================

// Get all invoices in trash
export function useTrashInvoices() {
  return useQuery({
    queryKey: invoiceKeys.trash(),
    queryFn: () => invoiceApi.getTrash(),
  })
}

// Restore invoice from trash
export function useRestoreInvoice() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: number) => invoiceApi.restore(id),
    onSuccess: (_data, id) => {
      refreshInvoiceLists(queryClient)
      queryClient.invalidateQueries({ queryKey: invoiceKeys.detail(id) })
      queryClient.invalidateQueries({ queryKey: invoiceKeys.trash() })
    },
  })
}

// Permanently delete invoice from trash
export function usePermanentDeleteInvoice() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: number) => invoiceApi.permanentDelete(id),
    onSuccess: async (_data, id) => {
      await forgetInvoice(queryClient, id)
      refreshInvoiceLists(queryClient)
      queryClient.invalidateQueries({ queryKey: invoiceKeys.trash() })
    },
  })
}
