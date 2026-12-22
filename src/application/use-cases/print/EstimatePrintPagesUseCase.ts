import type { ISlipStorage } from "@/src/application/services/ISlipStorage";
import {
  estimatePagesForFile,
  isImagePrintContentType,
  isPdfPrintContentType,
  summarizePrintPageEstimates,
  type PrintFileEstimate,
  type PrintPageEstimate,
} from "@/src/domain/services/print-pages";

export interface EstimatePrintPagesFile {
  storageKey: string;
  contentType: string;
}

/**
 * Estimate a print job's page count from its uploaded files: images = 1 page,
 * PDFs = counted pages, office docs = unknown (manual entry required).
 */
export class EstimatePrintPagesUseCase {
  constructor(private readonly storage: ISlipStorage) {}

  async execute(files: EstimatePrintPagesFile[]): Promise<PrintPageEstimate> {
    const perFile: PrintFileEstimate[] = [];
    for (const f of files) {
      if (isImagePrintContentType(f.contentType)) {
        perFile.push({ pages: 1, source: "image" });
        continue;
      }
      if (isPdfPrintContentType(f.contentType)) {
        try {
          const stored = await this.storage.read(f.storageKey);
          const pages = estimatePagesForFile(
            f.contentType,
            stored?.bytes ?? null,
          );
          perFile.push({ pages, source: pages ? "pdf" : "unknown" });
        } catch {
          perFile.push({ pages: null, source: "unknown" });
        }
        continue;
      }
      perFile.push({ pages: null, source: "unknown" });
    }
    return summarizePrintPageEstimates(perFile);
  }
}
