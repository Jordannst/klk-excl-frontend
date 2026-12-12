// Backend API Types - synchronized with Prisma schema

import type { InvoiceDateMode } from './invoice-date-mode'
import type { InvoicePdfColumnWidths } from './invoice-pdf-columns'

export type { InvoiceDateMode } from './invoice-date-mode'

export interface Transaksi {
  id: number
  version?: string // Display-only rows can omit this. Mutations require the server version.
  tanggal: string | null // ISO date string when present
  pengirim: string
  penerima: string
  coly: number
  berat: number
  min: number
  tarif: number
  total: number
  noResi: string
  keterangan?: string | null
  invoiceId?: number | null
  createdAt: string
}

export interface Invoice {
  id: number
  version: string
  title: string
  createdAt: string
  total: number
  count: number
  dateMode: InvoiceDateMode
  showKeteranganColumn: boolean
  printSettings?: InvoicePrintSettings | null
  transactions: Transaksi[]
}

// Last-used Print/PDF form data, persisted per invoice
export interface InvoicePrintSettings {
  tanggalSurat?: string
  nomorInvoice?: string
  namaPenerima?: string
  lokasiPenerima?: string
  biayaKirimDoc?: number
  penandatanganKiri?: string
  penandatanganKanan?: string
  signatureKiriId?: string | null
  signatureKananId?: string | null
  columnWidths?: InvoicePdfColumnWidths
  letterLayout?: InvoiceLetterLayout
}

// 'tight' puts the addressee beside the date and the bank details beside the
// totals so more rows fit on one page. Absent means 'standard'.
export type InvoiceLetterLayout = 'standard' | 'tight'

// List item (without transactions)
export interface InvoiceListItem {
  id: number
  title: string
  createdAt: string
  total: number
  count: number
  showKeteranganColumn: boolean
}

// Trash item (soft-deleted invoice)
export interface TrashInvoiceItem {
  id: number
  title: string
  createdAt: string
  deletedAt: string // When the invoice was moved to trash
  total: number
  count: number
}

// Request payloads
export interface CreateTransaksiPayload {
  tanggal?: string | null
  pengirim: string
  penerima: string
  coly: number
  berat: number
  min: number
  tarif: number
  total: number
  noResi: string
  keterangan?: string | null
  invoiceId?: number | null
}

export interface UpdateTransaksiPayload {
  expectedVersion: string
  tanggal?: string | null
  pengirim?: string
  penerima?: string
  coly?: number
  berat?: number
  min?: number
  tarif?: number
  total?: number
  noResi?: string
  keterangan?: string | null
}

export interface CreateInvoicePayload {
  title: string
  dateMode?: InvoiceDateMode
  showKeteranganColumn?: boolean
  transactions: CreateTransaksiPayload[]
}

export interface AppendInvoicePayload extends CreateInvoicePayload {
  expectedVersion: string
}

export interface UpdateInvoicePayload {
  expectedVersion?: string
  transactionDates?: { id: number; tanggal: string }[]
  title?: string
  dateMode?: InvoiceDateMode
  showKeteranganColumn?: boolean
  printSettings?: InvoicePrintSettings | null
}

// API Response types
export interface ApiError {
  error: string
}

export interface DeleteResponse {
  message: string
}

export interface DeleteTransaksiRequest {
  id: number
  expectedVersion: string
  confirmLast: boolean
}

export interface DeleteTransaksiResponse extends DeleteResponse {
  invoiceId: number | null
  invoiceDeleted: boolean
}

// Signature types
export interface Signature {
  id: string
  label: string
  imageData: string // Base64 encoded PNG
  createdAt: string
}

export interface CreateSignaturePayload {
  label: string
  imageData: string
}
