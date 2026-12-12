import axios from 'axios'
import type {
  Invoice,
  InvoiceListItem,
  TrashInvoiceItem,
  Transaksi,
  CreateInvoicePayload,
  AppendInvoicePayload,
  UpdateInvoicePayload,
  CreateTransaksiPayload,
  UpdateTransaksiPayload,
  DeleteResponse,
  DeleteTransaksiRequest,
  DeleteTransaksiResponse,
} from './types'
import { apiBaseUrl } from './api-base'

// Pagination response type
export interface PaginatedResponse<T> {
  data: T[]
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}

// Create axios instance with base URL
const api = axios.create({
  baseURL: apiBaseUrl,
  headers: {
    'Content-Type': 'application/json',
  },
  withCredentials: true, // Include cookies in requests for authentication
})

// Response interceptor to handle 401 errors
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (error.response?.status === 401) {
      // Try to refresh token
      try {
        await axios.post(
          `${apiBaseUrl}/auth/refresh`,
          {},
          { withCredentials: true }
        )
        // Retry the original request
        return api.request(error.config)
      } catch {
        // Refresh failed, redirect to login
        if (typeof window !== 'undefined') {
          window.location.href = '/login'
        }
      }
    }
    return Promise.reject(error)
  }
)

// Invoice API
export const invoiceApi = {
  // Get all invoices (paginated with search and date filter)
  getAll: async (
    page = 1,
    limit = 10,
    search = '',
    startDate?: string,
    endDate?: string
  ): Promise<PaginatedResponse<InvoiceListItem>> => {
    let url = `/invoice?page=${page}&limit=${limit}`
    if (search) url += `&search=${encodeURIComponent(search)}`
    if (startDate) url += `&startDate=${startDate}`
    if (endDate) url += `&endDate=${endDate}`
    const { data } = await api.get<PaginatedResponse<InvoiceListItem>>(url)
    return data
  },

  // Get invoice by ID with date mode and transactions
  getById: async (id: number): Promise<Invoice> => {
    const { data } = await api.get<Invoice>(`/invoice/${id}`)
    return data
  },

  // Create new invoice with batch transactions
  create: async (payload: CreateInvoicePayload): Promise<Invoice> => {
    const { data } = await api.post<Invoice>('/invoice', payload)
    return data
  },

  append: async (id: number, payload: AppendInvoicePayload): Promise<Invoice> => {
    const { data } = await api.post<Invoice>(`/invoice/${id}/append`, payload)
    return data
  },

  // Update invoice metadata
  update: async (id: number, payload: UpdateInvoicePayload): Promise<Invoice> => {
    const { data } = await api.put<Invoice>(`/invoice/${id}`, payload)
    return data
  },

  // Delete invoice (soft delete - moves to trash)
  delete: async (id: number): Promise<DeleteResponse> => {
    const { data } = await api.delete<DeleteResponse>(`/invoice/${id}`)
    return data
  },

  // Get all invoices in trash
  getTrash: async (): Promise<{ data: TrashInvoiceItem[] }> => {
    const { data } = await api.get<{ data: TrashInvoiceItem[] }>('/invoice/trash/list')
    return data
  },

  // Restore invoice from trash
  restore: async (id: number): Promise<DeleteResponse> => {
    const { data } = await api.post<DeleteResponse>(`/invoice/${id}/restore`)
    return data
  },

  // Permanently delete invoice from trash
  permanentDelete: async (id: number): Promise<DeleteResponse> => {
    const { data } = await api.delete<DeleteResponse>(`/invoice/${id}/permanent`)
    return data
  },
}

// Transaksi API
export const transaksiApi = {
  // Get all transactions
  getAll: async (): Promise<Transaksi[]> => {
    const { data } = await api.get<Transaksi[]>('/transaksi')
    return data
  },

  // Get transaction by ID
  getById: async (id: number): Promise<Transaksi> => {
    const { data } = await api.get<Transaksi>(`/transaksi/${id}`)
    return data
  },

  // Create new transaction
  create: async (payload: CreateTransaksiPayload): Promise<Transaksi> => {
    const { data } = await api.post<Transaksi>('/transaksi', payload)
    return data
  },

  // Update transaction
  update: async (id: number, payload: UpdateTransaksiPayload): Promise<Transaksi> => {
    const { data } = await api.put<Transaksi>(`/transaksi/${id}`, payload)
    return data
  },

  // Delete transaction
  delete: async ({ id, expectedVersion, confirmLast }: DeleteTransaksiRequest): Promise<DeleteTransaksiResponse> => {
    // Keep a confirmed delete in flight if the document is dismissed.
    const { data } = await api.delete<DeleteTransaksiResponse>(`/transaksi/${id}`, {
      params: { confirmLast, expectedVersion },
      adapter: 'fetch',
      fetchOptions: { keepalive: true },
    })
    return data
  },
}

// Health check
export const healthApi = {
  check: async (): Promise<{ status: string; timestamp: string }> => {
    const { data } = await api.get<{ status: string; timestamp: string }>('/health')
    return data
  },
}

// Stats API
export interface StatsResponse {
  database: {
    sizeBytes: number
    sizeMB: number
    limitMB: number
    usagePercent: number
  }
  counts: {
    invoices: number
    transactions: number
    signatures: number
  }
  storage: {
    signatureKB: number
  }
  updatedAt: string
}

export const statsApi = {
  getStats: async (): Promise<StatsResponse> => {
    const { data } = await api.get<StatsResponse>('/stats')
    return data
  },
}

// Signature API
import type { Signature, CreateSignaturePayload } from './types'

export const signatureApi = {
  // Get all signatures
  getAll: async (): Promise<Signature[]> => {
    const { data } = await api.get<Signature[]>('/signature')
    return data
  },

  // Create new signature
  create: async (payload: CreateSignaturePayload): Promise<Signature> => {
    const { data } = await api.post<Signature>('/signature', payload)
    return data
  },

  // Delete signature
  delete: async (id: string): Promise<DeleteResponse> => {
    const { data } = await api.delete<DeleteResponse>(`/signature/${id}`)
    return data
  },
}

export async function downloadInvoicePdf(payload: unknown, signal?: AbortSignal): Promise<Blob> {
  const response = await api.post('/pdf/invoice', payload, { responseType: 'blob', signal })
  return response.data
}

export async function downloadTransactionsPdf(payload: unknown): Promise<Blob> {
  const response = await api.post('/pdf/transactions', payload, { responseType: 'blob' })
  return response.data
}

export default api
