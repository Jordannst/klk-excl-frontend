import * as XLSX from "xlsx"
import type { InvoiceDateMode, Transaksi } from "./types"

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
})

export function formatInvoiceRowDate(tanggal: string | null, mode: InvoiceDateMode) {
  if (mode !== "enabled") return ""
  return tanggal ? dateFormatter.format(new Date(tanggal)) : "-"
}

export function transactionWorkbook(
  rows: Transaksi[],
  dateMode: InvoiceDateMode,
  showKeterangan: boolean
) {
  const showDate = dateMode !== "hidden-column"
  const headers = [
    ...(showDate ? ["Hari/Tgl"] : []),
    "No Stt", "Pengirim", "Penerima", "C", "Kg", "Min", "Tarif", "Jumlah",
    ...(showKeterangan ? ["Ket"] : []),
  ]
  const body = rows.map((item) => [
    ...(showDate ? [formatInvoiceRowDate(item.tanggal, dateMode)] : []),
    item.noResi, item.pengirim, item.penerima, item.coly, item.berat,
    item.min ?? "", item.tarif ?? 0, item.total,
    ...(showKeterangan ? [item.keterangan ?? ""] : []),
  ])
  const amountColumn = headers.indexOf("Jumlah")
  const total = rows.reduce((sum, row) => sum + row.total, 0)
  const footer = headers.map((_, index) => index === amountColumn ? total : "")
  const sheet = XLSX.utils.aoa_to_sheet([headers, ...body, footer])

  for (const c of [headers.indexOf("Tarif"), amountColumn]) {
    for (let r = 1; r <= body.length + 1; r++) {
      const cell = sheet[XLSX.utils.encode_cell({ r, c })]
      if (cell.t === "n") cell.z = "#,##0"
    }
  }
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, sheet, "Perhitungan Pengiriman Barang")
  return book
}
