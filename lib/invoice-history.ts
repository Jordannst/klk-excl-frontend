export type DateFilter = 'all' | 'today' | 'week' | 'month'

const timeZone = 'Asia/Makassar'
const businessDay = new Intl.DateTimeFormat('sv-SE', { timeZone })
export const invoiceMonth = new Intl.DateTimeFormat('id-ID', { timeZone, month: 'long', year: 'numeric' })
export const invoiceTime = new Intl.DateTimeFormat('id-ID', {
  timeZone, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

// The API expects inclusive calendar dates in WITA regardless of browser time zone.
export function invoiceDateRange(filter: DateFilter, now = new Date()) {
  if (filter === 'all') return { startDate: undefined, endDate: undefined }
  const endDate = businessDay.format(now)
  const start = new Date(endDate + 'T00:00:00Z')
  if (filter === 'week') start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7)
  if (filter === 'month') start.setUTCDate(1)
  return { startDate: start.toISOString().slice(0, 10), endDate }
}
