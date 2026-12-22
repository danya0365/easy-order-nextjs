import type {
  PrintJob,
  PrintJobWithFiles,
  PrintJobStatus,
  PrintColorMode,
  PrintPaperSize,
  PrintSided,
  PrintPaymentMethod,
} from "@/src/domain/entities";

export interface CreatePrintJobInput {
  shopId: string;
  customerId: string | null;
  code: string;
  customerName: string;
  customerPhone?: string | null;
  copies: number;
  colorMode: PrintColorMode;
  paperSize: PrintPaperSize;
  sided: PrintSided;
  note?: string | null;
  pageCount?: number;
  priceSatang?: number;
  paymentMethod?: PrintPaymentMethod | null;
  quoteLockedAt?: string | null;
}

export interface UpdatePrintQuoteInput {
  pageCount: number;
  priceSatang: number;
  quoteLockedAt: string;
}

export interface IPrintJobRepository {
  create(input: CreatePrintJobInput): Promise<PrintJob>;
  findById(id: string): Promise<PrintJob | null>;
  findByCodeWithFiles(
    code: string,
    shopId?: string,
  ): Promise<PrintJobWithFiles | null>;
  findByIdWithFiles(id: string): Promise<PrintJobWithFiles | null>;
  /** Always scoped by shopId — newest first. */
  listByShopWithFiles(shopId: string): Promise<PrintJobWithFiles[]>;
  /** Always scoped by shopId — a customer's own jobs, newest first. */
  listByCustomerWithFiles(
    shopId: string,
    customerId: string,
  ): Promise<PrintJobWithFiles[]>;
  updateStatus(id: string, status: PrintJobStatus): Promise<PrintJob>;
  /** Update page count + recomputed price snapshot (before payment). */
  updateQuote(id: string, input: UpdatePrintQuoteInput): Promise<PrintJob>;
  /**
   * Atomically mark an unpaid job paid (claims the payment). Returns null when
   * the job was already paid (idempotent guard against double-charge).
   */
  claimPayment(
    id: string,
    input: { paymentMethod: PrintPaymentMethod; paidAt: string },
  ): Promise<PrintJob | null>;
  /** Link the created order to a claimed job. */
  attachOrder(id: string, orderId: string): Promise<PrintJob>;
  /** Roll back a failed payment claim so the job can be retried. */
  revertClaim(id: string): Promise<void>;
}
