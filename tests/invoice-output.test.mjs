import assert from "node:assert/strict"
import test from "node:test"
import * as XLSX from "xlsx"
import { formatInvoiceRowDate, transactionWorkbook } from "../lib/invoice-output.ts"
import { createPrintSettingsSaver } from "../lib/print-settings.ts"

const row = {
  tanggal: "2026-09-08T00:00:00.000Z", noResi: "00123",
  pengirim: "Pengirim", penerima: "Penerima", coly: 1, berat: 5,
  min: 0, tarif: 5000, total: 25000, keterangan: "Uji",
}

test("tanggal tersimpan dan kosong mengikuti mode cetak", () => {
  assert.equal(formatInvoiceRowDate(row.tanggal, "enabled"), "08 Sep 2026")
  assert.equal(formatInvoiceRowDate(null, "enabled"), "-")
  for (const mode of ["blank-column", "hidden-column"]) {
    assert.equal(formatInvoiceRowDate(row.tanggal, mode), "")
    assert.equal(formatInvoiceRowDate(null, mode), "")
  }
})

for (const mode of ["enabled", "blank-column", "hidden-column"]) {
  for (const ket of [true, false]) {
    test(`ekspor angka XLSX dengan mode ${mode}, Ket ${ket}`, () => {
      const book = transactionWorkbook([row, { ...row, noResi: "00234" }], mode, ket)
      const bytes = XLSX.write(book, { type: "buffer", bookType: "xlsx" })
      const reopened = XLSX.read(bytes, { type: "buffer", cellNF: true })
      const sheet = reopened.Sheets[reopened.SheetNames[0]]
      const [headers, first] = XLSX.utils.sheet_to_json(sheet, { header: 1 })
      assert.equal(headers.includes("Ket"), ket)
      assert.equal(headers.includes("Hari/Tgl"), mode !== "hidden-column")
      if (mode !== "hidden-column") {
        assert.equal(first[0], mode === "enabled" ? "08 Sep 2026" : "")
      }
      assert.equal(first[headers.indexOf("No Stt")], "00123")
      for (const [label, r, amount] of [
        ["Min", 1, 0], ["Tarif", 1, 5000], ["Jumlah", 1, 25000], ["Jumlah", 3, 50000],
      ]) {
        const cell = sheet[XLSX.utils.encode_cell({ r, c: headers.indexOf(label) })]
        assert.equal(cell.t, "n")
        assert.equal(cell.v, amount)
        if (label !== "Min") assert.equal(cell.z, "#,##0")
      }
    })
  }
}

test("menutup tanpa edit tidak menyimpan dan pilihan tanda tangan tetap ada saat edit lain", async () => {
  const initial = { signatureKiriId: "kiri", signatureKananId: "kanan", namaPenerima: "Awal" }
  const writes = []
  const save = createPrintSettingsSaver(initial, async (value) => writes.push(value))
  await save({ ...initial })
  assert.deepEqual(writes, [])
  const changed = { ...initial, namaPenerima: "Baru" }
  const removed = { ...changed, signatureKiriId: null }
  await Promise.all([save(changed), save({ ...changed }), save(removed)])
  assert.deepEqual(writes, [changed, removed])
})

test("pengaturan yang gagal disimpan bisa dicoba kembali", async () => {
  let attempts = 0
  const save = createPrintSettingsSaver({}, async () => {
    if (++attempts === 1) throw new Error("Gagal")
  })
  const settings = { signatureKiriId: "kiri" }
  await assert.rejects(save(settings), /Gagal/)
  await save(settings)
  assert.equal(attempts, 2)
})

test("penutupan menunggu autosave agar editor berikutnya membaca tanda tangan terbaru", async () => {
  const gate = Promise.withResolvers()
  let cached = { signatureKiriId: "A", namaPenerima: "Awal" }
  const save = createPrintSettingsSaver(cached, async (settings) => {
    await gate.promise
    cached = settings
  })
  const changed = { ...cached, signatureKiriId: "B" }
  const autosave = save(changed)
  let closed = false
  const closing = save(changed).then(() => { closed = true })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(closed, false)
  gate.resolve()
  await Promise.all([autosave, closing])
  assert.equal(closed, true)

  const reopened = createPrintSettingsSaver(cached, async (settings) => { cached = settings })
  await reopened({ ...cached, namaPenerima: "Baru" })
  assert.deepEqual(cached, { signatureKiriId: "B", namaPenerima: "Baru" })
})
