import type {
  PrintJob,
  PrintJobWithFiles,
  PrintJobStatus,
  PrintColorMode,
  PrintPaperSize,
  PrintSided,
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
}
