"use client"

import * as React from "react"
import { FileText, Plus, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { ExpeditionForm } from "@/components/ExpeditionForm"
import { TransactionTable } from "@/components/TransactionTable"
import { InvoiceHistory } from "@/components/InvoiceHistory"
import { TransaksiSearch } from "@/components/TransaksiSearch"
import { ProtectedRoute } from "@/components/ProtectedRoute"
import { Navbar } from "@/components/Navbar"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { useInvoice } from "@/lib/hooks"
import type { Invoice } from "@/lib/types"

function DashboardContent() {
  // Selected invoice ID from history
  const [selectedInvoiceId, setSelectedInvoiceId] = React.useState<number | null>(null)
  const [highlightNoResi, setHighlightNoResi] = React.useState<string | undefined>(undefined)
  const [invoiceSearchQuery, setInvoiceSearchQuery] = React.useState("")
  const [showForm, setShowForm] = React.useState(true)
  const [formKey, setFormKey] = React.useState(0)
  const [isContinuingInvoice, setIsContinuingInvoice] = React.useState(false)
  const formRef = React.useRef<HTMLDivElement>(null)

  // Fetch selected invoice details
  const {
    data: selectedInvoice,
    isLoading: isLoadingInvoice,
    isFetching: isRefreshingInvoice,
    isError: invoiceError,
    refetch: refreshInvoice,
  } = useInvoice(selectedInvoiceId)

  /**
   * Handle successful invoice creation from ExpeditionForm
   * The form already saves to API, we just need to update UI state
   */
  const handleInvoiceCreated = (invoice: Invoice) => {
    // Select the newly created invoice
    setSelectedInvoiceId(invoice.id)
    // Hide form and show the table with the new invoice
    setShowForm(false)
  }

  const handleInvoiceContinued = (invoice: Invoice) => {
    setSelectedInvoiceId(invoice.id)
    setIsContinuingInvoice(false)
    setShowForm(false)
  }

  const handleCreateNew = () => {
    setIsContinuingInvoice(false)
    setShowForm(true)
    // Reset form dengan mengubah key
    setFormKey((prev) => prev + 1)
    // Scroll ke form
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 100)

    // Clear selection (mulai invoice baru)
    setSelectedInvoiceId(null)
  }

  const handleSelectInvoice = (id: number | null) => {
    setSelectedInvoiceId(id)
    setIsContinuingInvoice(false)
    setShowForm(false)
  }

  const handleSearchSelect = (invoiceId: number, noResi: string) => {
    setHighlightNoResi(noResi)
    handleSelectInvoice(invoiceId)
  }

  const handleContinueInvoice = () => {
    if (!selectedInvoice) return

    setIsContinuingInvoice(true)
    setShowForm(true)
    setFormKey((prev) => prev + 1)

    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 100)
  }

  const handleRefresh = async () => {
    if (selectedInvoiceId === null) return
    const result = await refreshInvoice()
    if (result.isError) toast.error("Gagal memuat ulang invoice. Coba lagi.")
  }

  const handleInvoiceDeleted = (id: number) => {
    // The user can switch invoices while a delayed delete is in flight.
    setSelectedInvoiceId((current) => current === id ? null : current)
  }

  return (
    <div className="min-h-screen bg-klk-canvas">
      {/* Shared Navbar */}
      <Navbar onNewInvoice={handleCreateNew} />

      {/* Content Area */}
      <main className="max-w-7xl mx-auto pt-20 px-4 sm:px-6 pb-8">
        <div className="grid grid-cols-1 lg:grid-cols-[248px_1fr] gap-[18px]">
          {/* Left Sidebar - Invoice History */}
          <div>
            <TransaksiSearch onSelect={handleSearchSelect} onQueryChange={setInvoiceSearchQuery} />
            <InvoiceHistory
              selectedId={selectedInvoiceId}
              onSelectInvoice={handleSelectInvoice}
              searchOverride={invoiceSearchQuery}
            />
          </div>

          {/* Right Side - Form and Table */}
          <div className="min-w-0 space-y-[18px]">
            {showForm && (
              <div ref={formRef}>
                <ExpeditionForm
                  key={formKey}
                  mode={isContinuingInvoice ? "append" : "create"}
                  invoice={isContinuingInvoice ? selectedInvoice ?? undefined : undefined}
                  onSubmitSuccess={isContinuingInvoice ? handleInvoiceContinued : handleInvoiceCreated}
                />
                <div className="flex items-center mt-6">
                  <Separator />
                </div>
              </div>
            )}

            {/* Loading state when fetching invoice */}
            {!showForm && isLoadingInvoice && (
              <div className="py-16 text-center">
                <Loader2 className="h-12 w-12 mx-auto mb-4 text-blue-500 animate-spin" />
                <p className="text-slate-500">Memuat data invoice...</p>
              </div>
            )}

            {/* Show selected invoice transactions */}
            {!showForm && !isLoadingInvoice && selectedInvoice && (
              <div className="space-y-4">
                <div className="flex justify-end">
                  <Button
                    onClick={handleContinueInvoice}
                    variant="outline"
                    className="border-blue-200 text-blue-700 hover:bg-blue-50"
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    Lanjutkan Invoice
                  </Button>
                </div>
                <TransactionTable
                  data={selectedInvoice.transactions}
                  onRefresh={handleRefresh}
                  isRefreshing={isRefreshingInvoice}
                  onInvoiceDeleted={handleInvoiceDeleted}
                  title={selectedInvoice.title}
                  invoiceId={selectedInvoice.id}
                  invoiceVersion={selectedInvoice.version}
                  dateMode={selectedInvoice.dateMode}
                  showKeteranganColumn={selectedInvoice.showKeteranganColumn}
                  printSettings={selectedInvoice.printSettings}
                  highlightNoResi={highlightNoResi}
                />
              </div>
            )}

            {/* Empty state when no invoice selected and form hidden */}
            {!showForm && !isLoadingInvoice && !selectedInvoice && (
              <div className="py-16 text-center">
                <FileText className="h-16 w-16 mx-auto mb-4 text-slate-300" />
                <h3 className="text-lg font-semibold text-slate-600 mb-2">
                  {invoiceError ? "Gagal memuat invoice" : selectedInvoiceId ? "Invoice sudah tidak tersedia" : "Pilih Invoice"}
                </h3>
                <p className="text-slate-400 mb-4">
                  Pilih invoice dari riwayat di sebelah kiri atau buat invoice baru
                </p>
                {invoiceError && (
                  <Button onClick={handleRefresh} disabled={isRefreshingInvoice} variant="outline" className="mr-2">
                    Coba lagi
                  </Button>
                )}
                <Button onClick={handleCreateNew} className="bg-blue-600 hover:bg-blue-700">
                  <Plus className="h-4 w-4 mr-2" />
                  Buat Invoice Baru
                </Button>
              </div>
            )}

            {/* Show empty table when form is visible but no data yet */}
            {showForm && (
              <TransactionTable data={[]} />
            )}
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="mt-8 py-4 px-6 border-t border-slate-200 bg-white/50">
        <div className="max-w-7xl mx-auto text-center">
          <p className="text-sm text-slate-500">
            © 2025 KLK Invoice. All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  )
}

// Wrap with ProtectedRoute for authentication
export default function Dashboard() {
  return (
    <ProtectedRoute>
      <DashboardContent />
    </ProtectedRoute>
  )
}
