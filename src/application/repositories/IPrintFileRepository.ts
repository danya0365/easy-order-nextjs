import type { PrintFile } from "@/src/domain/entities";

export interface CreatePrintFileInput {
  jobId: string;
  shopId: string;
  storageKey: string;
  fileName: string;
  sizeBytes: number;
  contentType: string;
}

export interface IPrintFileRepository {
  createMany(files: CreatePrintFileInput[]): Promise<PrintFile[]>;
  findById(id: string): Promise<PrintFile | null>;
  listByJobId(jobId: string): Promise<PrintFile[]>;
  /** All referenced storage keys — used by orphaned-file cleanup. */
  listAllStorageKeys(): Promise<string[]>;
}
