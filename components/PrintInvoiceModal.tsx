"use client"

import * as React from "react"
import { X, Printer, Loader2, Download, ChevronDown, ExternalLink, RefreshCw } from "lucide-react"
import { format } from "date-fns"
import { id } from "date-fns/locale"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { AutocompleteInput } from "@/components/ui/autocomplete-input"
import { SegmentedInvoiceInput } from "@/components/ui/segmented-invoice-input"
import { useSignatures } from "@/lib/hooks/useSignature"
import {
  isDateColumnVisible,
  normalizeInvoiceDateMode,
  type InvoiceDateMode,
} from "@/lib/invoice-date-mode"
import { downloadInvoicePdf } from "@/lib/api"
import { useUpdateInvoice } from "@/lib/hooks"
import { useInvoicePdfPreview } from "@/lib/hooks/useInvoicePdfPreview"
import { createPrintSettingsSaver } from "@/lib/print-settings"
import type { InvoicePdfColumnWidths } from "@/lib/invoice-pdf-columns"
import type { InvoiceLetterLayout, InvoicePrintSettings, Transaksi } from "@/lib/types"
import { InvoiceColumnWidthEditor } from "./InvoiceColumnWidthEditor"
import { InvoiceDocument } from "./InvoiceDocument"

interface InvoicePdfPaginationOptions {
  pageContentHeight: number
  firstPageBeforeTableHeight: number
  tableHeaderHeight: number
  rowHeights: number[]
  finalPageReserveHeight: number
  safetyReserveHeight: number
  firstPageSafetyReserveHeight: number
}

const A4_PORTRAIT_WIDTH_MM = 210
const A4_PORTRAIT_HEIGHT_MM = 297
// Must match the @page margin (1.5cm) in the print window so measured page
// capacity equals what the browser actually fits when printing.
const PDF_MARGIN_MM = 15
const PDF_CONTINUATION_TOP_PADDING = 12
const PDF_MIN_MIDDLE_PAGE_ROWS = 8

function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

const paginateInvoicePdfRows = (rows: Transaksi[], options: InvoicePdfPaginationOptions) => {
  if (rows.length === 0) {
    return [rows]
  }

  const chunks: Transaksi[][] = []
  let rowIndex = 0

  const getTableCapacity = (isFirstPage: boolean, includesFinalFooter: boolean) => {
    const beforeTableHeight = isFirstPage
      ? options.firstPageBeforeTableHeight
      : PDF_CONTINUATION_TOP_PADDING
    const tableCapacity =
      options.pageContentHeight -
      beforeTableHeight -
      options.tableHeaderHeight -
      options.safetyReserveHeight -
      (isFirstPage ? options.firstPageSafetyReserveHeight : 0)

    return includesFinalFooter ? tableCapacity - options.finalPageReserveHeight : tableCapacity
  }

  const getRowsHeight = (startIndex: number, endIndex: number) => {
    let height = 0
    for (let index = startIndex; index < endIndex; index += 1) {
      height += options.rowHeights[index] || 0
    }
    return height
  }

  const getPageEndIndex = (startIndex: number, capacity: number) => {
    let usedHeight = 0
    let endIndex = startIndex

    while (endIndex < rows.length) {
      const nextHeight = options.rowHeights[endIndex] || 0
      if (endIndex > startIndex && usedHeight + nextHeight > capacity) {
        break
      }

      usedHeight += nextHeight
      endIndex += 1
    }

    return endIndex
  }

  while (rowIndex < rows.length) {
    const isFirstPage = chunks.length === 0
    const finalCapacity = getTableCapacity(isFirstPage, true)

    if (getRowsHeight(rowIndex, rows.length) <= finalCapacity) {
      chunks.push(rows.slice(rowIndex))
      break
    }

    const normalCapacity = getTableCapacity(isFirstPage, false)
    let pageEndIndex = getPageEndIndex(rowIndex, normalCapacity)

    if (pageEndIndex >= rows.length) {
      const nextFinalCapacity = getTableCapacity(false, true)
      let finalStartIndex = rows.length - 1

      for (let index = rowIndex + 1; index < rows.length; index += 1) {
        if (getRowsHeight(index, rows.length) <= nextFinalCapacity) {
          finalStartIndex = index
          break
        }
      }

      const middlePageRows = finalStartIndex - rowIndex
      pageEndIndex = middlePageRows >= PDF_MIN_MIDDLE_PAGE_ROWS
        ? finalStartIndex
        : Math.max(rowIndex + 1, rows.length - 1)
    }

    chunks.push(rows.slice(rowIndex, pageEndIndex))
    rowIndex = pageEndIndex
  }

  return chunks
}

const LETTER_LAYOUT_OPTIONS: { value: InvoiceLetterLayout; label: string }[] = [
  { value: "standard", label: "Standar" },
  { value: "tight", label: "Ringkas" },
]

// Hides the viewer's own toolbar and side panel and fits the page to the width.
const PDF_VIEWER_PARAMS = "#toolbar=0&navpanes=0&view=FitH"

// The viewer reports `load` before it has painted the page, and offers no later
// signal, so the previous PDF covers the new one for this long after `load`.
// ponytail: fixed delay, a very large PDF may still blink; render pages to a
// canvas with pdf.js if that ever matters.
const PDF_PAINT_DELAY_MS = 400
// For a browser that never fires `load` for a PDF.
const PDF_LOAD_TIMEOUT_MS = 1500

/**
 * Shows the PDF at `url`. When the URL changes, the previous PDF stays on top
 * until the new one is painted, so the preview does not blink to an empty viewer.
 */
function PdfPreviewFrames({ url }: { url: string }) {
  const [shownUrl, setShownUrl] = React.useState(url)
  const [loadedUrl, setLoadedUrl] = React.useState(url)

  React.useEffect(() => {
    const timer = setTimeout(
      () => setShownUrl(url),
      loadedUrl === url ? PDF_PAINT_DELAY_MS : PDF_LOAD_TIMEOUT_MS
    )
    return () => clearTimeout(timer)
  }, [url, loadedUrl])

  // One iframe per PDF: changing `src` in place would add a browser history
  // entry for every refresh. Older first and never reordered, because moving
  // an iframe in the DOM reloads it.
  const frames = shownUrl === url ? [url] : [shownUrl, url]

  return (
    <div className="relative min-h-0 flex-1">
      {frames.map((frameUrl) => {
        const isLatest = frameUrl === url
        return (
          <iframe
            key={frameUrl}
            src={frameUrl + PDF_VIEWER_PARAMS}
            title={isLatest ? "Preview PDF invoice" : undefined}
            aria-hidden={!isLatest}
            tabIndex={isLatest ? undefined : -1}
            onLoad={isLatest ? () => setLoadedUrl(frameUrl) : undefined}
            className={`absolute inset-0 h-full w-full border-0 ${isLatest ? "" : "z-10"}`}
          />
        )
      })}
    </div>
  )
}

interface PrintInvoiceModalProps {
  isOpen: boolean
  onClose: () => void
  data: Transaksi[]
  invoiceTitle?: string
  dateMode?: InvoiceDateMode
  showKeteranganColumn?: boolean
  invoiceId?: number | null
  printSettings?: InvoicePrintSettings | null
  invoiceKey?: string
}

interface PrintFormData {
  tanggalSurat: string
  nomorInvoice: string
  namaPenerima: string
  lokasiPenerima: string
  biayaKirimDoc: number
  penandatanganKiri: string
  penandatanganKanan: string
}

export function PrintInvoiceModal(props: PrintInvoiceModalProps) {
  if (!props.isOpen) return null
  return <PrintInvoiceEditor key={props.invoiceKey} {...props} />
}

function PrintInvoiceEditor({ onClose, data, invoiceTitle, dateMode, showKeteranganColumn, invoiceId, printSettings: saved }: PrintInvoiceModalProps) {
  const [isPrinting, setIsPrinting] = React.useState(false)
  const [formData, setFormData] = React.useState<PrintFormData>(() => ({
    tanggalSurat: saved?.tanggalSurat ?? `Manado, ${format(new Date(), "dd MMMM yyyy", { locale: id })}`,
    nomorInvoice: saved?.nomorInvoice ?? "",
    namaPenerima: saved?.namaPenerima ?? "",
    lokasiPenerima: saved?.lokasiPenerima ?? "Jakarta",
    biayaKirimDoc: saved?.biayaKirimDoc ?? 0,
    penandatanganKiri: saved?.penandatanganKiri ?? "",
    penandatanganKanan: saved?.penandatanganKanan ?? "",
  }))
  const [isDownloadingPdf, setIsDownloadingPdf] = React.useState(false)
  const [biayaKirimDocDisplay, setBiayaKirimDocDisplay] = React.useState(() =>
    saved?.biayaKirimDoc ? saved.biayaKirimDoc.toLocaleString("id-ID") : ""
  )
  // Table column widths the user changed (mm); the rest follow the defaults.
  const [columnWidths, setColumnWidths] = React.useState<InvoicePdfColumnWidths>(() => {
    const widths = saved?.columnWidths
    return widths && typeof widths === "object" && !Array.isArray(widths) ? widths : {}
  })
  const [letterLayout, setLetterLayout] = React.useState<InvoiceLetterLayout>(
    saved?.letterLayout === "tight" ? "tight" : "standard"
  )

  // A missing image during loading or a failed fetch is not a user choice.
  const [signatureKiriId, setSignatureKiriId] = React.useState(saved?.signatureKiriId ?? null)
  const [signatureKananId, setSignatureKananId] = React.useState(saved?.signatureKananId ?? null)
  const { data: signatures, isFetching, isError, refetch } = useSignatures()
  const selectedSignatureKiri = signatures?.find((s) => s.id === signatureKiriId) ?? null
  const selectedSignatureKanan = signatures?.find((s) => s.id === signatureKananId) ?? null
  const missingLeft = Boolean(signatureKiriId && !selectedSignatureKiri?.imageData)
  const missingRight = Boolean(signatureKananId && !selectedSignatureKanan?.imageData)
  const signaturesReady = !missingLeft && !missingRight
  const unavailableLabel = isFetching ? "Memuat tanda tangan..." : "Tanda tangan belum tersedia"

  const currentDateMode = normalizeInvoiceDateMode(dateMode)
  const showDateColumn = isDateColumnVisible(currentDateMode)
  const currentShowKeteranganColumn = showKeteranganColumn !== false

  // Off-screen document rendering states
  const [logoBase64, setLogoBase64] = React.useState("")
  const [measuredChunks, setMeasuredChunks] = React.useState<Transaksi[][]>([])
  const [isPrintingActive, setIsPrintingActive] = React.useState(false)

  const measurementRef = React.useRef<HTMLDivElement>(null)
  const printRef = React.useRef<HTMLDivElement>(null)

  // Load logo as base64 on open
  React.useEffect(() => {
    let isMounted = true
    const loadLogo = async () => {
      try {
        // Same logo on white without transparency: the PDF engine embeds it as
        // is, where the transparent one cost about 1 MB per PDF.
        const response = await fetch('/klkexpress-pdf.png')
        const blob = await response.blob()
        const base64 = await new Promise<string>((resolve) => {
          const reader = new FileReader()
          reader.onloadend = () => resolve(reader.result as string)
          reader.readAsDataURL(blob)
        })
        if (isMounted) {
          setLogoBase64(base64)
        }
      } catch (error) {
        console.error('Failed to load logo:', error)
      }
    }
    loadLogo()
    return () => {
      isMounted = false
    }
  }, [])

  // Calculate totals
  const biayaHandling = data.reduce((sum, item) => sum + item.total, 0)
  const totalTagihan = biayaHandling + formData.biayaKirimDoc

  const handleChange = (field: keyof PrintFormData, value: string | number) => {
    setFormData(prev => ({ ...prev, [field]: value }))
  }

  const formatRupiah = (num: number): string => {
    return num.toLocaleString("id-ID")
  }

  const handleBiayaKirimDocChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputValue = e.target.value
    const cleanedValue = inputValue.replace(/\D/g, '')
    
    if (cleanedValue === '' || cleanedValue === '0') {
      setBiayaKirimDocDisplay("")
      handleChange("biayaKirimDoc", 0)
      return
    }

    const numericValue = parseFloat(cleanedValue) || 0
    setBiayaKirimDocDisplay(formatRupiah(numericValue))
    handleChange("biayaKirimDoc", numericValue)
  }

  const waitForImagesToLoad = async (container: HTMLElement) => {
    const images = Array.from(container.querySelectorAll("img"))
    await Promise.all(images.map((image) => {
      if (image.complete) {
        return Promise.resolve()
      }

      return new Promise<void>((resolve) => {
        image.onload = () => resolve()
        image.onerror = () => resolve()
      })
    }))
  }

  const measureInvoicePdfChunks = async () => {
    const container = measurementRef.current
    if (!container) {
      return {
        rowChunks: [data],
        pageContentHeight: 0,
        firstPageBeforeTableHeight: 0,
        tableHeaderHeight: 0,
        rowHeights: [],
      }
    }

    await waitForImagesToLoad(container)

    const root = container.firstElementChild as HTMLElement | null
    const table = container.querySelector('[data-pdf-table="true"]') as HTMLTableElement | null
    const tableHeader = table?.querySelector("thead") as HTMLElement | null
    const tableFooter = table?.querySelector("tfoot") as HTMLElement | null
    const tableRows = Array.from(table?.querySelectorAll("tbody tr") || []) as HTMLTableRowElement[]
    const afterTable = container.querySelector('[data-pdf-after-table="true"]') as HTMLElement | null

    if (!root || !table || !tableHeader || tableRows.length !== data.length) {
      return {
        rowChunks: [data],
        pageContentHeight: 0,
        firstPageBeforeTableHeight: 0,
        tableHeaderHeight: 0,
        rowHeights: [],
      }
    }

    const rootRect = root.getBoundingClientRect()
    const tableRect = table.getBoundingClientRect()
    const tableStyle = window.getComputedStyle(table)
    const rootStyle = window.getComputedStyle(root)
    const pageInnerWidthMm = A4_PORTRAIT_WIDTH_MM - PDF_MARGIN_MM * 2
    const pageInnerHeightMm = A4_PORTRAIT_HEIGHT_MM - PDF_MARGIN_MM * 2
    const pageContentHeight = rootRect.width * (pageInnerHeightMm / pageInnerWidthMm)
    const tableBottomMargin = parseFloat(tableStyle.marginBottom) || 0
    const rootPaddingBottom = parseFloat(rootStyle.paddingBottom) || 0
    const finalPageReserveHeight =
      (tableFooter?.getBoundingClientRect().height || 0) +
      tableBottomMargin +
      (afterTable?.getBoundingClientRect().height || 0) +
      rootPaddingBottom

    const rowHeights = tableRows.map((row) => row.getBoundingClientRect().height)
    const safetyReserveHeight = Math.max(...rowHeights, 24)
    const firstPageSafetyReserveHeight = safetyReserveHeight * 3
    const firstPageBeforeTableHeight = tableRect.top - rootRect.top
    const tableHeaderHeight = tableHeader.getBoundingClientRect().height

    const computedChunks = paginateInvoicePdfRows(data, {
      pageContentHeight,
      firstPageBeforeTableHeight,
      tableHeaderHeight,
      rowHeights,
      finalPageReserveHeight,
      safetyReserveHeight,
      firstPageSafetyReserveHeight,
    })

    return {
      rowChunks: computedChunks,
      pageContentHeight,
      firstPageBeforeTableHeight,
      tableHeaderHeight,
      rowHeights,
    }
  }

  const { mutateAsync: updateInvoice } = useUpdateInvoice()
  const hasColumnWidths = Object.keys(columnWidths).length > 0
  const settings = React.useMemo<InvoicePrintSettings>(() => ({
    ...formData,
    signatureKiriId,
    signatureKananId,
    ...(hasColumnWidths ? { columnWidths } : {}),
    ...(letterLayout === "tight" ? { letterLayout } : {}),
  }), [formData, signatureKiriId, signatureKananId, hasColumnWidths, columnWidths, letterLayout])

  const [saveSettings] = React.useState(() =>
    createPrintSettingsSaver(settings, async (printSettings) => {
      if (!invoiceId) return
      // An offline mutation would stay paused until reconnect, blocking close.
      if (!navigator.onLine) throw new Error("Tidak ada koneksi.")
      await updateInvoice({ id: invoiceId, payload: { printSettings } })
    })
  )
  const [closeState, setCloseState] = React.useState<"open" | "saving" | "failed">("open")
  const busy = isPrinting || isDownloadingPdf || closeState === "saving"

  React.useEffect(() => {
    if (closeState !== "open") return
    const timer = setTimeout(() => {
      void saveSettings(settings).catch(() => toast.error("Pengaturan cetak gagal disimpan."))
    }, 1200)
    return () => clearTimeout(timer)
  }, [saveSettings, settings, closeState])

  // The next editor reads from the invoice cache updated by this mutation.
  const handleClose = React.useCallback(async () => {
    setCloseState("saving")
    try {
      await saveSettings(settings)
      onClose()
    } catch {
      setCloseState("failed")
    }
  }, [saveSettings, settings, onClose])

  const handlePrint = async () => {
    if (!signaturesReady || busy) return
    setIsPrinting(true)
    const measurement = await measureInvoicePdfChunks()
    setMeasuredChunks(measurement.rowChunks)
    setIsPrintingActive(true)
  }

  // Handle printing asynchronously once paginated chunks are rendered
  React.useEffect(() => {
    const currentPrintEl = printRef.current
    if (!isPrintingActive || measuredChunks.length === 0 || !currentPrintEl) {
      return
    }

    const doPrint = () => {
      const printWindow = window.open("", "_blank")
      if (!printWindow) {
        setIsPrinting(false)
        setIsPrintingActive(false)
        setMeasuredChunks([])
        return
      }

      printWindow.document.write(`
        <!DOCTYPE html>
        <html>
          <head>
            <title>Invoice</title>
            <style>
              @media print {
                @page {
                  margin: 1.5cm;
                  size: A4 portrait;
                }
              }
              * {
                margin: 0;
                padding: 0;
                box-sizing: border-box;
              }
              body {
                font-family: Arial, sans-serif;
                font-size: 11px;
                line-height: 1.4;
                color: #000;
                background: #fff;
              }
              .pdf-keep-together {
                break-inside: avoid;
                page-break-inside: avoid;
              }
            </style>
          </head>
          <body>
            <div id="print-root"></div>
          </body>
        </html>
      `)
      printWindow.document.close()
      printWindow.document.title = `Invoice - ${invoiceTitle || 'KLK Express'}`

      const printRoot = printWindow.document.getElementById("print-root")
      if (printRoot) {
        const cloned = currentPrintEl.cloneNode(true)
        printRoot.appendChild(printWindow.document.importNode(cloned, true))
      }

      printWindow.focus()
      setTimeout(() => {
        printWindow.print()
        printWindow.close()
        setIsPrinting(false)
        setIsPrintingActive(false)
        setMeasuredChunks([])
        void handleClose()
      }, 500)
    }

    doPrint()
  }, [isPrintingActive, measuredChunks, invoiceTitle, handleClose])

  const pdfPayload = React.useMemo(
    () => ({
      invoiceTitle,
      dateMode: currentDateMode,
      showKeteranganColumn: currentShowKeteranganColumn,
      formData,
      selectedSignatureKiri,
      selectedSignatureKanan,
      logoBase64,
      ...(hasColumnWidths ? { columnWidths } : {}),
      ...(letterLayout === "tight" ? { letterLayout } : {}),
      transactions: data,
    }),
    [
      invoiceTitle,
      currentDateMode,
      currentShowKeteranganColumn,
      formData,
      selectedSignatureKiri,
      selectedSignatureKanan,
      logoBase64,
      hasColumnWidths,
      columnWidths,
      letterLayout,
      data,
    ]
  )

  // The preview is the real PDF from the backend, refreshed as the form changes.
  // Width and layout are set by clicks, so they refresh sooner than typed text.
  const preview = useInvoicePdfPreview(pdfPayload, signaturesReady, JSON.stringify([columnWidths, letterLayout]))

  const handleDownloadPdf = async () => {
    if (!signaturesReady || busy) return
    setIsDownloadingPdf(true)

    try {
      const sanitizedTitle = (invoiceTitle || 'Invoice_KLK')
        .replace(/[/\\?%*:|"<>]/g, '-')
        .replace(/\s+/g, '_')
        .trim()

      const pdf = await downloadInvoicePdf(pdfPayload)

      saveBlob(pdf, `${sanitizedTitle}.pdf`)
      await handleClose()
    } catch (error) {
      console.error("Error downloading PDF:", error)
    } finally {
      setIsDownloadingPdf(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Off-screen elements for measurement & printing */}
      {/* 180mm = printable width of A4 portrait with 1.5cm @page margins, so the
          off-screen layout wraps and measures exactly like the printed page. */}
      <div style={{ position: "absolute", left: "-10000px", top: "0px", width: "180mm", pointerEvents: "none", zIndex: -1, visibility: "hidden", background: "#fff" }}>
        <div ref={measurementRef}>
          <InvoiceDocument
            data={data}
            formData={formData}
            selectedSignatureKiri={selectedSignatureKiri}
            selectedSignatureKanan={selectedSignatureKanan}
            logoBase64={logoBase64}
            dateMode={currentDateMode}
            currentShowKeteranganColumn={currentShowKeteranganColumn}
            paginated={false}
          />
        </div>
        <div ref={printRef}>
          {measuredChunks.length > 0 ? (
            <InvoiceDocument
              data={data}
              formData={formData}
              selectedSignatureKiri={selectedSignatureKiri}
              selectedSignatureKanan={selectedSignatureKanan}
              logoBase64={logoBase64}
              dateMode={currentDateMode}
              currentShowKeteranganColumn={currentShowKeteranganColumn}
              paginated={true}
              rowChunks={measuredChunks}
            />
          ) : null}
        </div>
      </div>

      {/* Backdrop */}
      <div 
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
        onClick={busy ? undefined : handleClose}
      />
      
      {/* Modal */}
      <div className="relative m-3 flex h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl sm:m-4">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-white p-4">
          <h2 className="text-lg font-bold text-slate-800">Editor PDF Invoice</h2>
          <button
            onClick={handleClose}
            disabled={busy}
            aria-label="Tutup editor"
            className="p-2 rounded-lg hover:bg-slate-100 text-slate-500 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body: settings on the left, live PDF preview on the right.
            Below lg the two stack and the body scrolls as one. */}
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        {/* Settings */}
        <div inert={busy} className="space-y-5 p-5 lg:w-[380px] lg:shrink-0 lg:overflow-y-auto lg:border-r lg:border-slate-200">
          {/* Tanggal & Nomor Invoice */}
          <div className="grid grid-cols-1 gap-4">
            <div className="space-y-2">
              <Label className="text-sm font-semibold text-slate-700">Tanggal Surat</Label>
              <Input
                value={formData.tanggalSurat}
                onChange={(e) => handleChange("tanggalSurat", e.target.value)}
                placeholder="Manado, 13 Desember 2025"
                className="h-10"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-sm font-semibold text-slate-700">Nomor Invoice</Label>
              <SegmentedInvoiceInput
                value={formData.nomorInvoice}
                onChange={(value) => handleChange("nomorInvoice", value)}
              />
            </div>
          </div>
          
          {/* Penerima */}
          <div className="grid grid-cols-1 gap-4">
            <div className="space-y-2">
              <Label className="text-sm font-semibold text-slate-700">Nama Penerima</Label>
              <AutocompleteInput
                value={formData.namaPenerima}
                onChange={(value) => handleChange("namaPenerima", value)}
                storageKey="print_nama_penerima"
                placeholder="PT. ABC"
                className="h-10"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-sm font-semibold text-slate-700">Lokasi Penerima</Label>
              <AutocompleteInput
                value={formData.lokasiPenerima}
                onChange={(value) => handleChange("lokasiPenerima", value)}
                storageKey="print_lokasi_penerima"
                placeholder="Jakarta"
                className="h-10"
              />
            </div>
          </div>
          
          {/* Biaya */}
          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
            <div className="grid grid-cols-1 gap-4">
              <div className="space-y-1">
                <Label className="text-xs text-slate-500">Biaya Handling</Label>
                <p className="text-xl font-bold text-emerald-600">Rp {formatRupiah(biayaHandling)}</p>
                <p className="text-[10px] text-slate-400">Otomatis dari tabel</p>
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-slate-500">Biaya Kirim Doc</Label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-sm font-medium text-slate-500">Rp</span>
                  <Input
                    type="text"
                    inputMode="numeric"
                    value={biayaKirimDocDisplay}
                    onChange={handleBiayaKirimDocChange}
                    placeholder="0"
                    className="h-10 pl-10"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-slate-500">Total Tagihan</Label>
                <p className="text-xl font-bold text-blue-600">Rp {formatRupiah(totalTagihan)}</p>
                <p className="text-[10px] text-slate-400">Handling + Kirim Doc</p>
              </div>
            </div>
          </div>
          
          {/* Penandatangan */}
          <div className="grid grid-cols-1 gap-4">
            {(!signaturesReady || isError) && (
              <div role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
                {isFetching ? "Memuat tanda tangan..." : (
                  <>
                    {isError ? "Daftar tanda tangan gagal dimuat." : "Tanda tangan tersimpan tidak ditemukan."}
                    {!signaturesReady && " Pilih tanda tangan lain atau pilih Tanpa tanda tangan untuk melanjutkan."}
                    <button type="button" className="ml-1 font-semibold underline" onClick={() => void refetch()}>
                      Muat ulang
                    </button>
                  </>
                )}
              </div>
            )}
            <div className="space-y-3">
              <div className="space-y-2">
                <Label className="text-sm font-semibold text-slate-700">Penandatangan (PT. KLK Mdc)</Label>
                <AutocompleteInput
                  value={formData.penandatanganKiri}
                  onChange={(value) => handleChange("penandatanganKiri", value)}
                  storageKey="print_penandatangan_klk"
                  placeholder="Nama penandatangan"
                  className="h-10"
                />
              </div>
              {/* Signature selector */}
              <div className="space-y-1.5">
                <Label className="text-xs text-slate-500">Tanda Tangan (opsional)</Label>
                <div className="relative">
                  <select
                    value={signatureKiriId ?? ""}
                    aria-label="Tanda tangan PT. KLK Mdc"
                    onChange={(e) => setSignatureKiriId(e.target.value || null)}
                    className="w-full h-9 px-3 pr-8 text-sm border border-slate-200 rounded-lg bg-white appearance-none cursor-pointer hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  >
                    <option value="">Tanpa tanda tangan</option>
                    {missingLeft && <option disabled value={signatureKiriId!}>{unavailableLabel}</option>}
                    {signatures?.map((sig) => (
                      <option key={sig.id} value={sig.id}>{sig.label}</option>
                    ))}
                  </select>
                  <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
                </div>
                {/* Preview */}
                {selectedSignatureKiri && (
                  <div className="mt-2 p-2 bg-slate-50 rounded border border-slate-100 flex justify-center">
                    <img src={selectedSignatureKiri.imageData} alt="Preview" className="max-h-10 object-contain" />
                  </div>
                )}
              </div>
            </div>
            <div className="space-y-3">
              <div className="space-y-2">
                <Label className="text-sm font-semibold text-slate-700">Diketahui oleh</Label>
                <AutocompleteInput
                  value={formData.penandatanganKanan}
                  onChange={(value) => handleChange("penandatanganKanan", value)}
                  storageKey="print_penandatangan_diketahui"
                  placeholder="Nama yang mengetahui"
                  className="h-10"
                />
              </div>
              {/* Signature selector */}
              <div className="space-y-1.5">
                <Label className="text-xs text-slate-500">Tanda Tangan (opsional)</Label>
                <div className="relative">
                  <select
                    value={signatureKananId ?? ""}
                    aria-label="Tanda tangan diketahui oleh"
                    onChange={(e) => setSignatureKananId(e.target.value || null)}
                    className="w-full h-9 px-3 pr-8 text-sm border border-slate-200 rounded-lg bg-white appearance-none cursor-pointer hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  >
                    <option value="">Tanpa tanda tangan</option>
                    {missingRight && <option disabled value={signatureKananId!}>{unavailableLabel}</option>}
                    {signatures?.map((sig) => (
                      <option key={sig.id} value={sig.id}>{sig.label}</option>
                    ))}
                  </select>
                  <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
                </div>
                {/* Preview */}
                {selectedSignatureKanan && (
                  <div className="mt-2 p-2 bg-slate-50 rounded border border-slate-100 flex justify-center">
                    <img src={selectedSignatureKanan.imageData} alt="Preview" className="max-h-10 object-contain" />
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Tata letak surat pada PDF */}
          <fieldset className="rounded-lg border border-slate-200 p-4">
            <legend className="px-1 text-sm font-semibold text-slate-700">Tata letak surat</legend>
            <div className="grid grid-cols-2 gap-2">
              {LETTER_LAYOUT_OPTIONS.map((option) => (
                <label
                  key={option.value}
                  // `relative` keeps the hidden radio inside its label. Without it the
                  // radio is positioned against the editor box, sits below its visible
                  // area, and focusing it scrolls the whole editor out of place.
                  className={`relative cursor-pointer rounded-lg border px-3 py-2 text-center text-sm font-semibold transition-colors focus-within:ring-2 focus-within:ring-blue-500 ${
                    letterLayout === option.value
                      ? "border-klk-green bg-klk-green-tint text-klk-green"
                      : "border-slate-200 text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <input
                    type="radio"
                    name="letter-layout"
                    value={option.value}
                    checked={letterLayout === option.value}
                    onChange={() => setLetterLayout(option.value)}
                    className="sr-only"
                  />
                  {option.label}
                </label>
              ))}
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Ringkas menaruh penerima di kanan dan rekening di samping rincian biaya, supaya lebih
              banyak baris muat di satu halaman.
            </p>
          </fieldset>

          {/* Lebar kolom tabel pada PDF */}
          <InvoiceColumnWidthEditor
            showDate={showDateColumn}
            showKet={currentShowKeteranganColumn}
            value={columnWidths}
            onChange={setColumnWidths}
          />
        </div>
        
        {/* Preview */}
        <div className="flex h-[70vh] shrink-0 flex-col border-t border-slate-200 bg-klk-canvas lg:h-auto lg:min-w-0 lg:flex-1 lg:shrink lg:border-t-0">
          <div className="flex min-h-10 shrink-0 items-center justify-between gap-2 border-b border-klk-line bg-white px-4 py-2">
            <div className="flex min-w-0 items-center gap-2 text-[12.5px]" aria-live="polite">
              {preview.error ? (
                <>
                  <span className="font-medium text-klk-red">Preview gagal diperbarui</span>
                  <button
                    type="button"
                    onClick={preview.retry}
                    className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-klk-line-strong px-2.5 font-semibold text-klk-ink-2 transition-colors hover:bg-klk-canvas"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Coba lagi
                  </button>
                </>
              ) : preview.isLoading ? (
                <span className="inline-flex items-center gap-1.5 text-klk-ink-3">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {preview.url ? "Memperbarui..." : "Membuat preview..."}
                </span>
              ) : (
                <span className="text-klk-ink-3">Preview PDF</span>
              )}
            </div>
            {preview.url && (
              <a
                href={preview.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-klk-line-strong px-2.5 text-[12.5px] font-semibold text-klk-ink-2 transition-colors hover:bg-klk-canvas"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Buka di tab baru
              </a>
            )}
          </div>
          {preview.url ? (
            <PdfPreviewFrames url={preview.url} />
          ) : (
            <div className="flex min-h-0 flex-1 items-center justify-center p-6 text-center text-sm text-klk-ink-3">
              {!signaturesReady
                ? "Preview menunggu tanda tangan yang dipilih."
                : preview.error
                ? "Preview belum bisa dibuat. Periksa koneksi lalu coba lagi."
                : "Preview PDF akan muncul di sini."}
            </div>
          )}
        </div>
        </div>

        {/* Footer */}
        {closeState === "failed" && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 bg-amber-50 px-5 py-3 text-sm text-amber-900">
            Pengaturan cetak gagal disimpan.
            <button type="button" className="font-semibold underline" onClick={onClose} disabled={busy}>
              Tutup tanpa menyimpan
            </button>
          </div>
        )}
        <div className="flex shrink-0 flex-col-reverse justify-end gap-3 border-t border-slate-200 bg-slate-50 p-4 sm:flex-row">
          <Button
            variant="outline"
            onClick={handleClose}
            disabled={busy}
            className="w-full sm:w-auto px-6"
          >
            {closeState === "saving" ? "Menyimpan..." : closeState === "failed" ? "Simpan ulang" : "Batal"}
          </Button>
          <Button
            variant="outline"
            onClick={handlePrint}
            disabled={!signaturesReady || busy || !formData.nomorInvoice || !formData.namaPenerima}
            className="w-full sm:w-auto px-6"
          >
            {isPrinting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Memproses...
              </>
            ) : (
              <>
                <Printer className="mr-2 h-4 w-4" />
                Print Invoice
              </>
            )}
          </Button>
          <Button
            onClick={handleDownloadPdf}
            disabled={!signaturesReady || busy || !formData.nomorInvoice || !formData.namaPenerima}
            className="w-full sm:w-auto px-6 bg-klk-green hover:bg-klk-green-hover text-white"
          >
            {isDownloadingPdf ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Membuat PDF...
              </>
            ) : (
              <>
                <Download className="mr-2 h-4 w-4" />
                Download PDF
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  )
}
