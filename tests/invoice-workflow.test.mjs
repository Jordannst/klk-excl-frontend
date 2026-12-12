import assert from 'node:assert/strict'
import test from 'node:test'
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { AxiosError } from 'axios'
import { transactionChanges, transactionPreviewTotal } from '../lib/transaction-changes.ts'
import { invoiceDateRange } from '../lib/invoice-history.ts'
import {
  cacheInvoice, forgetInvoice, invoiceKeys, refreshInvoiceLists, refreshOnConflict, transaksiKeys,
} from '../lib/hooks/invoice-cache.ts'

const row = {
  id: 9, version: 'old', noResi: 'STT-09', pengirim: 'Kota A', penerima: 'Kota B',
  coly: 1, berat: 5, min: 0, tarif: 5000, total: 25000, tanggal: '2026-09-08T00:00:00.000Z',
}

test('editing a name keeps old billing fields and a hidden date out of the request', () => {
  const edit = { ...row, penerima: 'Kota C', tanggal: undefined }
  assert.deepEqual(transactionChanges(row, edit), { expectedVersion: 'old', penerima: 'Kota C' })
  assert.deepEqual(transactionChanges(row, { ...edit, tanggal: '2026-09-08' }), {
    expectedVersion: 'old', penerima: 'Kota C',
  })
  assert.equal(transactionChanges(row, { ...row, tanggal: '2026-09-08' }), null)
})

test('display-only data without a server version cannot generate an update', () => {
  assert.equal(transactionChanges({ ...row, version: undefined }, { ...row, penerima: 'Kota C' }), null)
})

test('a name edit preserves a historical total in the preview and on save', () => {
  const historical = { ...row, total: 27600 }
  const edit = { ...row, tanggal: undefined, penerima: 'Kota C' }
  assert.equal(transactionPreviewTotal(historical, edit), 27600)
  assert.deepEqual(transactionChanges(historical, edit), { expectedVersion: 'old', penerima: 'Kota C' })
  assert.equal(transactionPreviewTotal(historical, { ...edit, berat: 8 }), 40000)
})

test('edits preserve the billing formula including zero tariff and minimum weight', () => {
  const edit = { ...row, tanggal: undefined }
  assert.deepEqual(transactionChanges(row, { ...edit, berat: 8 }), {
    expectedVersion: 'old', berat: 8, total: 40000,
  })
  assert.deepEqual(transactionChanges(row, { ...edit, min: 9 }), {
    expectedVersion: 'old', min: 9, total: 45000,
  })
  assert.deepEqual(transactionChanges(row, { ...edit, tarif: 0 }), {
    expectedVersion: 'old', tarif: 0, total: 0,
  })
})

test('calendar filters respect WITA midnight, week and month boundaries', () => {
  const midnight = new Date('2026-11-30T16:00:00.000Z')
  assert.deepEqual(invoiceDateRange('today', new Date(midnight.getTime() - 1)), {
    startDate: '2026-11-30', endDate: '2026-11-30',
  })
  assert.deepEqual(invoiceDateRange('today', midnight), { startDate: '2026-12-01', endDate: '2026-12-01' })
  assert.deepEqual(invoiceDateRange('week', midnight), { startDate: '2026-11-30', endDate: '2026-12-01' })
  assert.deepEqual(invoiceDateRange('month', midnight), { startDate: '2026-12-01', endDate: '2026-12-01' })
  assert.deepEqual(invoiceDateRange('all', midnight), { startDate: undefined, endDate: undefined })
})

test('the same STT query must search again immediately after an invoice mutation', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } })
  let deletedAt = null
  const query = {
    queryKey: [...transaksiKeys.searches(), row.noResi],
    queryFn: async () => [{ invoice: { deletedAt } }],
  }
  await client.fetchQuery(query)
  deletedAt = '2026-12-11T16:00:00.000Z'
  refreshInvoiceLists(client)
  assert.deepEqual(await client.fetchQuery(query), [{ invoice: { deletedAt } }])
  client.clear()
})

test('a conflict reloads active details and a last-row delete clears the observed result', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } })
  const invoice = { id: 42, transactions: [row], version: 'initial' }
  const queryKey = invoiceKeys.detail(invoice.id)
  await cacheInvoice(client, invoice)
  const observer = new QueryObserver(client, {
    queryKey,
    queryFn: async () => ({ ...invoice, version: 'latest' }),
  })
  const stop = observer.subscribe(() => {})
  const conflict = new AxiosError('Conflict', 'ERR_BAD_REQUEST', undefined, undefined, { status: 409 })
  await refreshOnConflict(client, conflict)
  assert.equal(observer.getCurrentResult().data.version, 'latest')
  await forgetInvoice(client, invoice.id)
  assert.equal(observer.getCurrentResult().data, null)
  stop()
  client.clear()
})
