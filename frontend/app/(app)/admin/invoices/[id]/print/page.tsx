import { InvoicePrint } from '@/features/admin/components/invoice-print'

/** COM-1 (phase 11): an invoice as a printable page. The browser's print dialog saves it as PDF; no PDF library. */
export default async function InvoicePrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <InvoicePrint invoiceId={id} />
}
