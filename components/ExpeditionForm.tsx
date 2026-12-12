"use client"

import * as React from "react"
import { isAxiosError } from "axios"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import * as z from "zod"
import { format } from "date-fns"
import { User, Building2, Plus, Save, Trash2, Pencil, X, Loader2 } from "lucide-react"
import { toast } from "sonner"

import { InvoiceDateModeField } from "@/components/InvoiceDateModeField"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { AutocompleteInput } from "@/components/ui/autocomplete-input"
import { DateInputWithShortcuts } from "@/components/ui/date-input-with-shortcuts"
import { Separator } from "@/components/ui/separator"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { useAppendInvoice, useCreateInvoice } from "@/lib/hooks"
import {
  getDateCellText,
  isDateColumnVisible,
  isDateInputEnabled,
  isRowDateRequired,
  normalizeInvoiceDateMode,
  type InvoiceDateMode,
} from "@/lib/invoice-date-mode"
import type { CreateInvoicePayload, Invoice } from "@/lib/types"

const DRAFT_STORAGE_KEY = "klk_invoice_draft"

const formSchema = z
  .object({
    title: z.string().min(1, "Judul wajib diisi"),
    dateMode: z.custom<InvoiceDateMode>((value) => {
      try {
        normalizeInvoiceDateMode(value)
        return true
      } catch {
        return false
      }
    }, "Mode tanggal tidak valid"),
    showKeteranganColumn: z.boolean(),
    date: z.string(),
    stt: z.string().min(3, "Nomor STT wajib diisi"),
    sender: z.string().min(2, "Nama pengirim minimal 2 karakter"),
    receiver: z.string().min(2, "Nama penerima minimal 2 karakter"),
    coly: z.coerce.number().int("Coly harus bilangan bulat").min(1, "Minimal 1 koli"),
    kg: z.coerce.number().int("Berat harus bilangan bulat").min(1, "Minimal 1 kg"),
    min: z.coerce.number().int("Minimum harus bilangan bulat").min(0, "Minimal 0 kg"),
    tarif: z.coerce.number().min(0, "Tarif tidak valid"),
    total: z.coerce.number().min(0, "Total tidak valid"),
    keterangan: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (isRowDateRequired(data.dateMode) && !data.date) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["date"],
        message: "Tanggal wajib diisi",
      })
    }
  })

export type ExpeditionFormInput = z.input<typeof formSchema>
export type ExpeditionFormData = z.output<typeof formSchema>

export type BatchPayload = {
  title: string
  createdAt: string
  dateMode: InvoiceDateMode
  transactions: ExpeditionFormData[]
}

type DraftStorageShape = {
  items?: unknown
  title?: unknown
  dateMode?: unknown
  showKeteranganColumn?: unknown
  defaultSender?: unknown
  defaultReceiver?: unknown
}

const dateModeHelpText: Record<InvoiceDateMode, string> = {
  enabled: "Tanggal aktif untuk setiap transaksi",
  "blank-column": "Kolom tanggal akan dibiarkan kosong",
  "hidden-column": "Kolom tanggal disembunyikan",
}

const createDefaultDraftTitle = () => `Invoice KLK ${format(new Date(), "dd MMM")}`

const createDefaultRowDate = () => format(new Date(), "yyyy-MM-dd")

const getRowDateValue = (dateMode: InvoiceDateMode, date: string | null | undefined): string => {
  return isDateInputEnabled(dateMode) ? date ?? "" : ""
}

const getStoredRowDate = (date: string | null | undefined): string => {
  return date ?? ""
}

type DraftPartyDefaults = {
  sender: string
  receiver: string
}

const normalizeDraftPartyValue = (value: unknown) => {
  return typeof value === "string" ? value.trim() : ""
}

const normalizeDraftPartyDefaults = (sender: unknown, receiver: unknown): DraftPartyDefaults | null => {
  const normalizedSender = normalizeDraftPartyValue(sender)
  const normalizedReceiver = normalizeDraftPartyValue(receiver)

  if (!normalizedSender || !normalizedReceiver) {
    return null
  }

  return {
    sender: normalizedSender,
    receiver: normalizedReceiver,
  }
}

const normalizeShowKeteranganColumn = (value: unknown) => {
  return typeof value === "boolean" ? value : true
}

const createEmptyRowValues = (
  title: string,
  dateMode: InvoiceDateMode,
  date?: string | null,
  defaults?: DraftPartyDefaults | null,
  showKeteranganColumn = true
): ExpeditionFormData => ({
  title,
  dateMode,
  showKeteranganColumn,
  date: isDateInputEnabled(dateMode) ? date || createDefaultRowDate() : "",
  stt: "",
  sender: defaults?.sender ?? "",
  receiver: defaults?.receiver ?? "",
  coly: 1,
  kg: 1,
  min: 0,
  tarif: 0,
  total: 0,
  keterangan: "",
})

const normalizeDraftItem = (
  item: Partial<ExpeditionFormData>,
  fallbackDateMode: InvoiceDateMode
): ExpeditionFormData => {
  const dateMode = normalizeInvoiceDateMode(item.dateMode ?? fallbackDateMode)

  return {
    title: typeof item.title === "string" ? item.title : "",
    dateMode,
    showKeteranganColumn: normalizeShowKeteranganColumn((item as Partial<ExpeditionFormData> & { showKeteranganColumn?: unknown }).showKeteranganColumn),
    date: getStoredRowDate(item.date),
    stt: typeof item.stt === "string" ? item.stt : "",
    sender: typeof item.sender === "string" ? item.sender : "",
    receiver: typeof item.receiver === "string" ? item.receiver : "",
    coly: typeof item.coly === "number" ? item.coly : 1,
    kg: typeof item.kg === "number" ? item.kg : 1,
    min: typeof item.min === "number" ? item.min : 0,
    tarif: typeof item.tarif === "number" ? item.tarif : 0,
    total: typeof item.total === "number" ? item.total : 0,
    keterangan: typeof item.keterangan === "string" ? item.keterangan : "",
  }
}

const normalizeDraftItems = (items: unknown, fallbackDateMode: InvoiceDateMode): ExpeditionFormData[] => {
  if (!Array.isArray(items)) {
    return []
  }

  return items.map((item) => normalizeDraftItem((item ?? {}) as Partial<ExpeditionFormData>, fallbackDateMode))
}

const getDraftDateText = (date: string | null | undefined, dateMode: InvoiceDateMode) => {
  if (dateMode === "enabled" && date) {
    return format(new Date(date), "dd MMM yyyy")
  }

  return getDateCellText(date, dateMode)
}

const formatRupiah = (value: number | string): string => {
  const numValue = typeof value === "string" ? parseFloat(value.replace(/\./g, "")) || 0 : value
  return numValue.toLocaleString("id-ID")
}

const parseRupiah = (value: string): number => {
  return parseFloat(value.replace(/\./g, "")) || 0
}

const focusSttField = (setFocus: ReturnType<typeof useForm<ExpeditionFormInput, unknown, ExpeditionFormData>>["setFocus"], delay = 50) => {
  setTimeout(() => {
    setFocus("stt")
  }, delay)
}

const getDateHelpText = (dateMode: InvoiceDateMode, isDateEnabled: boolean) => {
  if (isDateEnabled) {
    return "Tanggal akan disimpan per transaksi."
  }

  if (dateMode === "blank-column") {
    return "Tanggal transaksi tidak wajib diisi. Draft tetap menampilkan kolom tanggal kosong."
  }

  return "Tanggal transaksi tidak wajib diisi. Draft menyembunyikan kolom tanggal."
}

const hasPendingRowData = (
  values: {
    stt?: string
    sender?: string
    receiver?: string
    coly?: number
    kg?: number
    min?: number
    tarif?: number
    keterangan?: string
  },
  defaults?: DraftPartyDefaults | null
) => {
  const normalizedSender = values.sender?.trim() ?? ""
  const normalizedReceiver = values.receiver?.trim() ?? ""
  const matchesDefaultSender = normalizedSender !== "" && normalizedSender === (defaults?.sender ?? "")
  const matchesDefaultReceiver = normalizedReceiver !== "" && normalizedReceiver === (defaults?.receiver ?? "")

  return Boolean(
    (values.stt && values.stt.trim() !== "") ||
      (normalizedSender !== "" && !matchesDefaultSender) ||
      (normalizedReceiver !== "" && !matchesDefaultReceiver) ||
      values.coly !== 1 ||
      values.kg !== 1 ||
      values.min !== 0 ||
      values.tarif !== 0 ||
      (values.keterangan && values.keterangan.trim() !== "")
  )
}

type ExpeditionFormMode = "create" | "append"

interface ExpeditionFormProps {
  mode?: ExpeditionFormMode
  invoice?: Invoice
  onSubmitSuccess?: (invoice: Invoice) => void
}

export function ExpeditionForm({
  mode = "create",
  invoice,
  onSubmitSuccess,
}: ExpeditionFormProps) {
  const isAppendMode = mode === "append"
  // The dashboard mounts a new form per invoice. A refetch must never replace a draft's baseline.
  const [appendBase, setAppendBase] = React.useState(invoice)
  const invoiceChanged = isAppendMode && invoice?.version !== appendBase?.version
  const [temporaryItems, setTemporaryItems] = React.useState<ExpeditionFormData[]>([])
  const [editingStt, setEditingStt] = React.useState<string | null>(null)
  const [tarifDisplay, setTarifDisplay] = React.useState<string>("")
  const [draftPartyDefaults, setDraftPartyDefaults] = React.useState<DraftPartyDefaults | null>(null)
  const titleInputRef = React.useRef<HTMLInputElement>(null)
  const preservedCreateDateRef = React.useRef<string>(createDefaultRowDate())
  const preservedEditingDateRef = React.useRef<string>("")

  const createInvoiceMutation = useCreateInvoice()
  const appendInvoiceMutation = useAppendInvoice()
  const isSubmitting = createInvoiceMutation.isPending || appendInvoiceMutation.isPending

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    setFocus,
    formState: { errors },
  } = useForm<ExpeditionFormInput, unknown, ExpeditionFormData>({
    resolver: zodResolver(formSchema),
    defaultValues: createEmptyRowValues(
      invoice?.title ?? createDefaultDraftTitle(),
      invoice?.dateMode ?? "enabled",
      createDefaultRowDate(),
      null,
      invoice?.showKeteranganColumn ?? true
    ),
  })

  const currentDateMode = watch("dateMode")
  const currentShowKeteranganColumn = watch("showKeteranganColumn")
  const currentDate = watch("date")
  const titleValue = watch("title")
  const sttValue = watch("stt")
  const senderValue = watch("sender")
  const receiverValue = watch("receiver")
  const colyValue = Number(watch("coly")) || 0
  const kgValue = Number(watch("kg")) || 0
  const minValue = Number(watch("min")) || 0
  const tarifValue = Number(watch("tarif")) || 0
  const keteranganValue = watch("keterangan")
  const isDraftPartyLocked = Boolean(draftPartyDefaults)
  const isDateEnabled = isDateInputEnabled(currentDateMode)
  const showDraftDateColumn = isDateColumnVisible(currentDateMode)
  const showDraftKeteranganColumn = currentShowKeteranganColumn !== false
  const grandTotalLabelColSpan = showDraftDateColumn ? 7 : 6

  React.useEffect(() => {
    if (tarifValue > 0) {
      setTarifDisplay(formatRupiah(tarifValue))
    } else {
      setTarifDisplay("")
    }
  }, [tarifValue])

  React.useEffect(() => {
    focusSttField(setFocus)
  }, [setFocus])

  React.useEffect(() => {
    if (isAppendMode) {
      return
    }

    const stored = typeof window !== "undefined" ? localStorage.getItem(DRAFT_STORAGE_KEY) : null
    if (!stored) {
      return
    }

    try {
      const parsed = JSON.parse(stored) as DraftStorageShape
      const draftDateMode = normalizeInvoiceDateMode(parsed?.dateMode)
      const draftTitle = typeof parsed?.title === "string" && parsed.title.trim() !== ""
        ? parsed.title
        : createDefaultDraftTitle()
      const draftItems = normalizeDraftItems(parsed?.items, draftDateMode)
      const storedDefaults = normalizeDraftPartyDefaults(parsed?.defaultSender, parsed?.defaultReceiver)
      const storedShowKeteranganColumn = normalizeShowKeteranganColumn(parsed?.showKeteranganColumn)

      setTemporaryItems(draftItems)
      setDraftPartyDefaults(storedDefaults)
      reset(createEmptyRowValues(draftTitle, draftDateMode, createDefaultRowDate(), storedDefaults, storedShowKeteranganColumn))
    } catch (error) {
      console.warn("Failed to parse draft from localStorage", error)
    }
  }, [isAppendMode, reset])

  const acceptLatestMetadata = () => {
    if (!invoice || !appendBase) return
    setAppendBase(invoice)
    if (invoice.title !== appendBase.title) setValue("title", invoice.title)
    if (invoice.dateMode !== appendBase.dateMode || invoice.transactions.some((row) => !row.tanggal)) {
      setValue("dateMode", invoice.dateMode)
    }
    if (invoice.showKeteranganColumn !== appendBase.showKeteranganColumn) {
      setValue("showKeteranganColumn", invoice.showKeteranganColumn)
    }
  }

  const changeDateMode = (value: InvoiceDateMode) => {
    if (value === "enabled" && invoice?.transactions.some((row) => !row.tanggal)) {
      toast.error("Lengkapi tanggal transaksi lama di detail invoice sebelum mengaktifkan tanggal.")
      return
    }
    setValue("dateMode", value, { shouldValidate: true })
  }

  React.useEffect(() => {
    if (!isDateEnabled || !currentDate) {
      return
    }

    if (editingStt) {
      preservedEditingDateRef.current = currentDate
      return
    }

    preservedCreateDateRef.current = currentDate
  }, [currentDate, editingStt, isDateEnabled])

  React.useEffect(() => {
    if (isDateEnabled) {
      if (!currentDate) {
        if (editingStt) {
          if (preservedEditingDateRef.current) {
            setValue("date", preservedEditingDateRef.current, { shouldValidate: true })
          }
          return
        }

        setValue("date", preservedCreateDateRef.current || createDefaultRowDate(), { shouldValidate: true })
      }
      return
    }

    if (currentDate !== "") {
      setValue("date", "", { shouldValidate: true })
    }
  }, [currentDate, editingStt, isDateEnabled, setValue])

  React.useEffect(() => {
    if (temporaryItems.length === 0) {
      return
    }

    setTemporaryItems((prev) => {
      const next = prev.map((item) => ({
        ...item,
        dateMode: currentDateMode,
      }))

      const hasChanged = next.some((item, index) => item.dateMode !== prev[index]?.dateMode)

      return hasChanged ? next : prev
    })
  }, [currentDateMode, temporaryItems.length])

  React.useEffect(() => {
    if (isAppendMode || typeof window === "undefined") return

    localStorage.setItem(
      DRAFT_STORAGE_KEY,
      JSON.stringify({
        items: temporaryItems.map((item) => ({
          ...item,
          dateMode: currentDateMode,
          date: getStoredRowDate(item.date),
        })),
        title: titleValue,
        dateMode: currentDateMode,
        showKeteranganColumn: currentShowKeteranganColumn,
        defaultSender: draftPartyDefaults?.sender ?? null,
        defaultReceiver: draftPartyDefaults?.receiver ?? null,
      })
    )
  }, [isAppendMode, temporaryItems, titleValue, currentDateMode, currentShowKeteranganColumn, draftPartyDefaults])

  const handleTarifChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const cleanedValue = e.target.value.replace(/\D/g, "")

    if (cleanedValue === "" || cleanedValue === "0") {
      setTarifDisplay("")
      setValue("tarif", 0)
      return
    }

    const numericValue = parseFloat(cleanedValue) || 0
    setTarifDisplay(formatRupiah(numericValue))
    setValue("tarif", numericValue, { shouldValidate: true })
  }

  React.useEffect(() => {
    const effectiveKg = Math.max(kgValue, minValue)
    const calculatedTotal = effectiveKg * tarifValue
    setValue("total", calculatedTotal)
  }, [kgValue, minValue, tarifValue, setValue])

  const resetFormForNextRow = React.useCallback(
    (title: string, dateMode: InvoiceDateMode, date?: string | null) => {
      reset(createEmptyRowValues(title, dateMode, date, draftPartyDefaults, currentShowKeteranganColumn))
    },
    [currentShowKeteranganColumn, draftPartyDefaults, reset]
  )

  const handleLockDraftParties = () => {
    const nextDefaults = normalizeDraftPartyDefaults(senderValue, receiverValue)

    if (!nextDefaults) {
      toast.error("Isi Pengirim dan Penerima terlebih dahulu sebelum mengunci default invoice")
      return
    }

    setDraftPartyDefaults(nextDefaults)
    setValue("sender", nextDefaults.sender, { shouldValidate: true })
    setValue("receiver", nextDefaults.receiver, { shouldValidate: true })
    toast.success("Pengirim dan Penerima dikunci sebagai default invoice draft")
  }

  const handleUnlockDraftParties = () => {
    setDraftPartyDefaults(null)
    toast.info("Default Pengirim dan Penerima untuk invoice draft dilepas")
  }

  const handleAddRow = (data: ExpeditionFormData) => {
    const dateMode = normalizeInvoiceDateMode(data.dateMode ?? currentDateMode)
    const normalizedTitle = (data.title || titleValue || "").trim()

    if (!normalizedTitle) {
      toast.error("Judul wajib diisi")
      titleInputRef.current?.focus()
      return
    }

    const normalizedStt = (data.stt || "").trim()
    if (!normalizedStt) {
      toast.error("No STT wajib diisi")
      setFocus("stt")
      return
    }

    const isDuplicate = temporaryItems.some(
      (item) => item.stt.trim().toLowerCase() === normalizedStt.toLowerCase() && (editingStt ? item.stt !== editingStt : true)
    )
    if (isDuplicate) {
      toast.error(`No STT ${normalizedStt} sudah ada di daftar draft`)
      return
    }

    const effectiveKg = Math.max(data.kg, data.min)
    const calculatedTotal = effectiveKg * data.tarif

    const existingEditingItem = editingStt
      ? temporaryItems.find((item) => item.stt === editingStt)
      : null

    const nextStoredDate = isDateInputEnabled(dateMode)
      ? getStoredRowDate(data.date)
      : existingEditingItem?.date ?? ""

    const newItem: ExpeditionFormData = {
      ...data,
      title: normalizedTitle,
      dateMode,
      showKeteranganColumn: currentShowKeteranganColumn,
      date: nextStoredDate,
      stt: normalizedStt,
      total: calculatedTotal,
    }

    if (editingStt) {
      setTemporaryItems((prev) => prev.map((item) => (item.stt === editingStt ? newItem : item)))
      toast.success("Baris diperbarui", {
        description: `STT: ${newItem.stt} - Total: Rp ${calculatedTotal.toLocaleString("id-ID")}`,
      })
      setEditingStt(null)
      preservedEditingDateRef.current = ""
    } else {
      setTemporaryItems((prev) => [...prev, newItem])
      toast.success("Baris ditambahkan", {
        description: `STT: ${newItem.stt} - Total: Rp ${calculatedTotal.toLocaleString("id-ID")}`,
      })
    }

    resetFormForNextRow(normalizedTitle, dateMode, currentDate)
    setTarifDisplay("")
    focusSttField(setFocus, 100)
  }

  const handleRemoveItem = (index: number) => {
    setTemporaryItems((prev) => prev.filter((_, i) => i !== index))
    toast.info("Baris dihapus dari draft")
  }

  const handleEditItem = (stt: string) => {
    const item = temporaryItems.find((row) => row.stt === stt)
    if (!item) return

    const itemDateMode = normalizeInvoiceDateMode(item.dateMode ?? currentDateMode)

    preservedEditingDateRef.current = item.date ?? ""
    setEditingStt(stt)
    reset({
      title: titleValue || item.title || createDefaultDraftTitle(),
      dateMode: itemDateMode,
      showKeteranganColumn: currentShowKeteranganColumn,
      date: getRowDateValue(itemDateMode, item.date),
      stt: item.stt,
      sender: item.sender,
      receiver: item.receiver,
      coly: item.coly,
      kg: item.kg,
      min: item.min,
      tarif: item.tarif,
      total: item.total,
      keterangan: item.keterangan || "",
    })
    setTarifDisplay(item.tarif ? formatRupiah(item.tarif) : "")
    focusSttField(setFocus)
  }

  const handleCancelEdit = () => {
    setEditingStt(null)
    preservedEditingDateRef.current = ""
    resetFormForNextRow(titleValue || createDefaultDraftTitle(), currentDateMode, currentDate)
    setTarifDisplay("")
    focusSttField(setFocus)
  }

  const handleSaveReport = async () => {
    if (isSubmitting || invoiceChanged || (isAppendMode && !appendBase)) return
    const hasFormData = hasPendingRowData(
      {
        stt: sttValue,
        sender: senderValue,
        receiver: receiverValue,
        coly: colyValue,
        kg: kgValue,
        min: minValue,
        tarif: tarifValue,
        keterangan: keteranganValue,
      },
      draftPartyDefaults
    )

    if (temporaryItems.length === 0) {
      toast.error("Daftar laporan masih kosong", {
        description: "Tambahkan minimal 1 baris terlebih dahulu",
      })
      return
    }

    if (hasFormData) {
      toast.warning("Masih ada data di form yang belum ditambahkan. Klik 'Tambah Baris' atau kosongkan form dulu.")
      return
    }

    if (!titleValue || titleValue.trim() === "") {
      toast.error("Judul wajib diisi")
      titleInputRef.current?.focus()
      return
    }

    if (currentDateMode === "enabled" && temporaryItems.some((item) => !item.date)) {
      toast.error("Semua tanggal transaksi harus diisi saat mode tanggal aktif")
      return
    }

    const invalidWeight = temporaryItems.find((row) => !Number.isInteger(row.kg) || row.kg < 1)
    if (invalidWeight) {
      toast.error(`Berat STT ${invalidWeight.stt} harus bilangan bulat minimal 1 kg.`)
      return
    }

    const payload: CreateInvoicePayload = {
      title: titleValue.trim(),
      dateMode: currentDateMode,
      showKeteranganColumn: currentShowKeteranganColumn,
      transactions: temporaryItems.map((item) => ({
        tanggal: currentDateMode === "enabled" ? getStoredRowDate(item.date) || null : null,
        pengirim: item.sender,
        penerima: item.receiver,
        coly: item.coly,
        berat: item.kg,
        min: item.min,
        tarif: item.tarif,
        total: item.total,
        noResi: item.stt,
        keterangan: item.keterangan || undefined,
      })),
    }

    try {
      if (isAppendMode && appendBase) {
        const result = await appendInvoiceMutation.mutateAsync({
          id: appendBase.id,
          payload: { ...payload, expectedVersion: appendBase.version },
        })
        toast.success("Invoice berhasil dilanjutkan", {
          description: `${temporaryItems.length} transaksi baru ditambahkan`,
        })
        onSubmitSuccess?.(result)
        return
      }
      const result = await createInvoiceMutation.mutateAsync(payload)

      toast.success("Laporan berhasil disimpan", {
        description: `${temporaryItems.length} transaksi telah ditambahkan ke database`,
      })

      setTemporaryItems([])
      setDraftPartyDefaults(null)
      if (typeof window !== "undefined") {
        localStorage.removeItem(DRAFT_STORAGE_KEY)
      }

      reset(createEmptyRowValues(createDefaultDraftTitle(), "enabled", createDefaultRowDate(), null, true))
      setTarifDisplay("")
      setEditingStt(null)

      if (onSubmitSuccess) {
        onSubmitSuccess(result)
      }
    } catch (error: unknown) {
      if (isAppendMode && isAxiosError(error) && error.response?.status === 409) {
        toast.error("Invoice berubah. Periksa data terbaru sebelum menyimpan kembali. Baris draft tetap tersedia.")
        return
      }
      const message = isAxiosError(error) ? error.response?.data?.error : undefined
      toast.error(message || "Penyimpanan belum terkonfirmasi. Periksa invoice sebelum mencoba lagi.")
    }
  }

  const effectiveKg = Math.max(kgValue, minValue)
  const grandTotal = temporaryItems.reduce((sum, item) => sum + item.total, 0)

  return (
    <Card className="w-full rounded-xl border-klk-line shadow-[0_1px_2px_rgba(16,24,40,.05)]">
      <CardHeader>
        <CardTitle>{isAppendMode ? "Lanjutkan Invoice" : "Input Transaksi / STT"}</CardTitle>
        <CardDescription>
          {isAppendMode
            ? "Tambahkan transaksi baru ke invoice yang sudah tersimpan"
            : "Masukkan data pengiriman baru (Batch Input)"}
        </CardDescription>
      </CardHeader>

      <CardContent aria-busy={isSubmitting} inert={isSubmitting}>
        {isAppendMode && !invoice && (
          <p role="alert" className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            Invoice sudah tidak tersedia. Baris draft belum disimpan.
          </p>
        )}
        {invoice && invoiceChanged && !isSubmitting && (
          <div role="alert" className="mb-4 space-y-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            <p>
              Invoice terbaru “{invoice.title}” berisi {invoice.transactions.length} transaksi.
              Periksa STT sebelum menyimpan lagi. Pengaturan yang berubah akan mengikuti invoice terbaru.
              Baris draft tetap tersedia.
            </p>
            <details>
              <summary className="cursor-pointer">Lihat STT yang sudah tersimpan</summary>
              <p className="mt-1 break-words">{invoice.transactions.map((row) => row.noResi).join(", ")}</p>
            </details>
            <Button type="button" onClick={acceptLatestMetadata} variant="outline" size="sm">
              Gunakan versi terbaru
            </Button>
          </div>
        )}
        <form onSubmit={handleSubmit(handleAddRow)} className="space-y-6">
          <div className="space-y-2">
            <Label htmlFor="title" className="text-sm font-semibold text-slate-700">
              Judul File (contoh: Invoice KLK 20 Jan)
            </Label>
            <Input
              id="title"
              ref={titleInputRef}
              placeholder="Judul File"
              className="h-12 text-base font-semibold border-klk-line-strong focus:border-klk-green focus:ring-klk-green"
              value={titleValue || ""}
              onChange={(e) => setValue("title", e.target.value, { shouldValidate: true })}
            />
            {errors.title && <p className="text-xs text-red-500">{errors.title.message}</p>}
          </div>

          <div className="space-y-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4">
            <InvoiceDateModeField
              value={currentDateMode}
              onChange={changeDateMode}
            />

            <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-slate-700">Tampilkan kolom Ket</p>
                <p className="text-xs text-slate-500">
                  Kolom Keterangan bersifat opsional dan pengaturan ini akan disimpan untuk invoice ini.
                </p>
              </div>
              <Button
                type="button"
                variant={showDraftKeteranganColumn ? "default" : "outline"}
                size="sm"
                onClick={() => setValue("showKeteranganColumn", !showDraftKeteranganColumn, { shouldValidate: true })}
              >
                {showDraftKeteranganColumn ? "Kolom Ket tampil" : "Kolom Ket disembunyikan"}
              </Button>
            </div>

            <p className="text-xs text-slate-500">
              {showDraftKeteranganColumn
                ? "Kolom Ket akan ditampilkan pada draft, detail invoice, print/PDF, dan Excel."
                : "Kolom Ket disembunyikan pada draft, detail invoice, print/PDF, dan Excel, tetapi data keterangannya tetap tersimpan."}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="date" className="text-sm font-semibold text-slate-700">
                Tanggal (per transaksi)
              </Label>
              {isDateEnabled ? (
                <DateInputWithShortcuts
                  id="date"
                  value={currentDate}
                  onChange={(val) => setValue("date", val, { shouldValidate: true })}
                />
              ) : (
                <Input
                  id="date"
                  value={dateModeHelpText[currentDateMode]}
                  disabled
                  readOnly
                  className="h-12 text-base border-slate-200 bg-slate-100 text-slate-500"
                />
              )}
              {errors.date && <p className="text-xs text-red-500">{errors.date.message}</p>}
            </div>

            <div className="space-y-2">
              <Label htmlFor="stt" className="text-sm font-semibold text-slate-700">
                No STT
              </Label>
              <Input
                id="stt"
                placeholder="Masukkan No. STT"
                className="h-12 text-base font-bold text-lg border-klk-line-strong focus:border-klk-green focus:ring-klk-green"
                {...register("stt")}
              />
              {errors.stt && <p className="text-xs text-red-500">{errors.stt.message}</p>}
            </div>
          </div>

          <p className="text-xs text-slate-500 -mt-2">
            {getDateHelpText(currentDateMode, isDateEnabled)}
          </p>

          <div className="space-y-3">
            <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50/80 p-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-slate-700">Default Pengirim & Penerima invoice</p>
                <p className="text-xs text-slate-500">
                  Kunci kedua field ini agar otomatis terisi lagi saat menambah baris baru dalam draft yang sama.
                </p>
              </div>
              <Button
                type="button"
                variant={draftPartyDefaults ? "outline" : "default"}
                size="sm"
                onClick={draftPartyDefaults ? handleUnlockDraftParties : handleLockDraftParties}
                disabled={!draftPartyDefaults && (!senderValue?.trim() || !receiverValue?.trim())}
                className="shrink-0"
              >
                {draftPartyDefaults ? "Lepas default draft" : "Gunakan sebagai default invoice ini"}
              </Button>
            </div>

            {draftPartyDefaults && (
              <p className="text-xs text-emerald-600">
                Default draft aktif. Setelah tambah/update/batal edit, Pengirim dan Penerima akan kembali ke nilai ini.
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="sender" className="text-sm font-semibold text-slate-700 flex items-center gap-2">
                  <User className="h-4 w-4 text-klk-green" />
                  Pengirim
                </Label>
                <AutocompleteInput
                  id="sender"
                  value={senderValue || ""}
                  onChange={(val) => setValue("sender", val, { shouldValidate: true })}
                  storageKey="invoice_pengirim"
                  placeholder="Nama Pengirim"
                  disabled={isDraftPartyLocked}
                  className="h-12 text-base border-klk-line-strong focus:border-klk-green focus:ring-klk-green"
                />
                {errors.sender && <p className="text-xs text-red-500">{errors.sender.message}</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="receiver" className="text-sm font-semibold text-slate-700 flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-emerald-500" />
                  Penerima
                </Label>
                <AutocompleteInput
                  id="receiver"
                  value={receiverValue || ""}
                  onChange={(val) => setValue("receiver", val, { shouldValidate: true })}
                  storageKey="invoice_penerima"
                  placeholder="Nama Penerima"
                  disabled={isDraftPartyLocked}
                  className="h-12 text-base border-slate-200 focus:border-emerald-500 focus:ring-emerald-500"
                />
                {errors.receiver && <p className="text-xs text-red-500">{errors.receiver.message}</p>}
              </div>
            </div>
          </div>
          <div className="bg-slate-50 p-4 rounded-lg border border-slate-200 grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-4 items-end">
            <div className="space-y-2">
              <Label htmlFor="coly" className="text-sm font-semibold text-slate-700">
                C (Coly)
              </Label>
              <Input
                id="coly"
                type="number"
                min={1}
                className="h-12 text-base text-center font-semibold border-klk-line-strong focus:border-klk-green focus:ring-klk-green"
                {...register("coly")}
              />
              {errors.coly && <p className="text-xs text-red-500">{errors.coly.message}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="kg" className="text-sm font-semibold text-slate-700">
                Kg (Berat)
              </Label>
              <Input
                id="kg"
                type="number"
                step="1"
                min={1}
                className="h-12 text-base text-center font-semibold border-klk-line-strong focus:border-klk-green focus:ring-klk-green"
                {...register("kg")}
              />
              {errors.kg && <p className="text-xs text-red-500">{errors.kg.message}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="min" className="text-sm font-semibold text-slate-700">
                Min (Kg)
              </Label>
              <Input
                id="min"
                type="number"
                step="1"
                min={0}
                className="h-12 text-base text-center font-semibold border-klk-line-strong focus:border-klk-green focus:ring-klk-green"
                {...register("min")}
              />
              {errors.min && <p className="text-xs text-red-500">{errors.min.message}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="tarif" className="text-sm font-semibold text-slate-700">
                Tarif /Kg
              </Label>
              <div className="relative">
                <span className="absolute left-3 top-3.5 text-xs font-semibold text-slate-500">Rp</span>
                <Input
                  id="tarif"
                  type="text"
                  inputMode="numeric"
                  placeholder="0"
                  value={tarifDisplay}
                  onChange={handleTarifChange}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault()
                      handleSubmit(handleAddRow)()
                    }
                  }}
                  onBlur={(e) => {
                    const numValue = parseRupiah(e.target.value)
                    if (numValue > 0) {
                      setTarifDisplay(formatRupiah(numValue))
                    }
                  }}
                  className="pl-10 h-12 text-base text-center font-semibold border-klk-line-strong focus:border-klk-green focus:ring-klk-green"
                />
              </div>
            </div>
            <div className="space-y-2 col-span-2 md:col-span-4 lg:col-span-1">
              <Label htmlFor="keterangan" className="text-sm font-semibold text-slate-700">
                Ket (Opsional)
              </Label>
              <AutocompleteInput
                id="keterangan"
                value={keteranganValue || ""}
                onChange={(val) => setValue("keterangan", val, { shouldValidate: true })}
                storageKey="invoice_keterangan"
                placeholder="Keterangan..."
                className="h-12 text-base border-klk-line-strong focus:border-klk-green focus:ring-klk-green"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row justify-between items-center gap-6">
            <div className="space-y-1 w-full sm:w-auto text-center sm:text-left">
              <Label className="text-sm font-semibold text-slate-600 uppercase tracking-wider">Total Tagihan</Label>
              <div className="text-4xl font-black text-klk-green tabular-nums">
                Rp {(Number(watch("total")) || 0).toLocaleString("id-ID")}
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Berat yang digunakan: <span className="font-bold text-slate-700">{effectiveKg} kg</span>{" "}
                {kgValue < minValue ? `(Min ${minValue} kg)` : `(Berat ${kgValue} kg)`}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 w-full sm:w-auto">
              {editingStt && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleCancelEdit}
                  className="h-12 px-6 text-base font-semibold border-2 border-slate-400 text-slate-600 hover:bg-slate-50 transition-all"
                >
                  <X className="mr-2 h-5 w-5" />
                  Batal
                </Button>
              )}
              <Button
                type="submit"
                variant="outline"
                className="h-12 px-8 text-base font-bold border-2 border-klk-green text-klk-green hover:bg-klk-green hover:text-white transition-all shadow-md active:scale-95"
              >
                {editingStt ? (
                  <>
                    <Pencil className="mr-2 h-5 w-5" />
                    Update Baris
                  </>
                ) : (
                  <>
                    <Plus className="mr-2 h-5 w-5" />
                    Tambah Baris (+)
                  </>
                )}
              </Button>
            </div>
          </div>
        </form>

        {temporaryItems.length > 0 && (
          <div className="mt-8 space-y-4">
            <Separator />
            <div>
              <h3 className="text-lg font-bold text-slate-900 mb-4">Draft Laporan</h3>
              <div className="rounded-lg border border-slate-200 overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-slate-50">
                      <TableHead className="text-center font-bold text-slate-700">No</TableHead>
                      <TableHead className="font-bold text-slate-700">STT</TableHead>
                      {showDraftDateColumn && (
                        <TableHead className="font-bold text-slate-700">Tgl</TableHead>
                      )}
                      <TableHead className="font-bold text-slate-700">Pengirim</TableHead>
                      <TableHead className="font-bold text-slate-700">Penerima</TableHead>
                      <TableHead className="text-right font-bold text-slate-700">Coly</TableHead>
                      <TableHead className="text-right font-bold text-slate-700">Kg</TableHead>
                      <TableHead className="text-right font-bold text-slate-700">Total</TableHead>
                      {showDraftKeteranganColumn && (
                        <TableHead className="font-bold text-slate-700">Ket</TableHead>
                      )}
                      <TableHead className="text-center font-bold text-slate-700">Aksi</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {temporaryItems.map((item, index) => (
                      <TableRow key={`${item.stt}-${index}`} className="hover:bg-slate-50">
                        <TableCell className="text-center text-slate-600 font-medium">{index + 1}</TableCell>
                        <TableCell className="font-klk-mono font-bold text-klk-blue">{item.stt}</TableCell>
                        {showDraftDateColumn && (
                          <TableCell className="text-slate-700">
                            {getDraftDateText(item.date, currentDateMode)}
                          </TableCell>
                        )}
                        <TableCell className="text-slate-700">{item.sender}</TableCell>
                        <TableCell className="text-slate-700">{item.receiver}</TableCell>
                        <TableCell className="text-right font-semibold text-amber-600">{item.coly}</TableCell>
                        <TableCell className="text-right font-medium text-slate-700">{item.kg}</TableCell>
                        <TableCell className="text-right">
                          <span className="font-bold text-emerald-600">Rp {item.total.toLocaleString("id-ID")}</span>
                        </TableCell>
                        {showDraftKeteranganColumn && (
                          <TableCell className="text-slate-600">{item.keterangan || "-"}</TableCell>
                        )}
                        <TableCell className="text-center">
                          <div className="flex justify-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => handleEditItem(item.stt)}
                              className="h-8 w-8 p-0 text-klk-green hover:text-klk-green-hover hover:bg-klk-green-tint"
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => handleRemoveItem(index)}
                              className="h-8 w-8 p-0 text-red-600 hover:text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                    <TableRow className="bg-emerald-50 font-bold border-t-2 border-emerald-200">
                      <TableCell colSpan={grandTotalLabelColSpan} className="text-right text-emerald-800">
                        GRAND TOTAL:
                      </TableCell>
                      <TableCell className="text-right">
                        <span className="text-xl text-emerald-700">Rp {grandTotal.toLocaleString("id-ID")}</span>
                      </TableCell>
                      {showDraftKeteranganColumn ? <TableCell></TableCell> : null}
                      <TableCell></TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>
            </div>
          </div>
        )}

        {temporaryItems.length > 0 && (
          <div className="mt-6 pt-6 border-t border-slate-200">
            <Button
              type="button"
              onClick={handleSaveReport}
              disabled={isSubmitting || invoiceChanged || (isAppendMode && !invoice)}
              className="w-full h-14 text-lg font-bold bg-klk-green hover:bg-klk-green-hover text-white shadow-lg disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 h-6 w-6 animate-spin" />
                  Menyimpan...
                </>
              ) : (
                <>
                  <Save className="mr-2 h-6 w-6" />
                  {isAppendMode ? "TAMBAHKAN KE INVOICE" : "SIMPAN LAPORAN SELESAI"}
                </>
              )}
            </Button>
            <p className="text-xs text-slate-500 text-center mt-2">
              {temporaryItems.length} transaksi akan disimpan sebagai 1 laporan
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
